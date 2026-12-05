import express from 'express';
import os from 'os';
import Stripe from 'stripe';
import { cropImageForCanvas } from '../lib/imageProcessor';
import { getOrder, updateOrderPaymentStatus, updateOrderWithPrintify } from '../lib/orderService';
import { getCanvasVariant, PRINTIFY_CONFIG } from '../lib/printifyCanvasSizes';
import type { PrintifyImageUpload } from '../lib/printifyService';
import { PremiumOrder, PremiumOrderStatus } from '../models';

/**
 * Get the base URL for the backend (for serving temporary files)
 * In production, use API_BASE_URL from environment variables
 * In development, auto-detect or use localhost
 */
function getBaseUrl(): string {
  // In production, use API_BASE_URL from environment
  if (process.env.NODE_ENV === 'production' && process.env.API_BASE_URL) {
    try {
      const url = new URL(process.env.API_BASE_URL);
      return url.origin; // Returns protocol + hostname + port
    } catch (e) {
      console.warn('⚠️ Invalid API_BASE_URL, falling back to auto-detection');
    }
  }
  
  // In development, try to get from environment or auto-detect
  if (process.env.API_BASE_URL) {
    try {
      const url = new URL(process.env.API_BASE_URL);
      return url.origin;
    } catch (e) {
      // Invalid URL, fall through to auto-detection
    }
  }
  
  // Auto-detect network IP for development
  const networkInterfaces = os.networkInterfaces();
  let ip = 'localhost';
  for (const interfaceName in networkInterfaces) {
    const addresses = networkInterfaces[interfaceName];
    if (addresses) {
      for (const addr of addresses) {
        if (addr.family === 'IPv4' && !addr.internal && addr.address.startsWith('192.168.')) {
          ip = addr.address;
          break;
        }
      }
    }
    if (ip !== 'localhost') break;
  }
  
  const port = process.env.PORT || '3001';
  return `http://${ip}:${port}`;
}

const router = express.Router();

// Initialize Stripe
const stripeKey = process.env.STRIPE_SECRET_KEY;
if (!stripeKey && process.env.NODE_ENV === 'production') {
  throw new Error('STRIPE_SECRET_KEY environment variable is required in production');
}

const stripe = stripeKey ? new Stripe(stripeKey, {
  apiVersion: '2025-10-29.clover',
}) : null as any;

/**
 * POST /webhooks/stripe
 * Handle Stripe webhook events
 * This webhook is called by Stripe when payment events occur
 */
router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe) {
    console.error('❌ Stripe is not configured. Cannot process webhook.');
    return res.status(500).json({ error: 'Stripe is not configured' });
  }
  
  const sig = req.headers['stripe-signature'];

  if (!sig) {
    console.error('No Stripe signature found');
    return res.status(400).send('Missing signature');
  }

  let event: Stripe.Event;

  try {
    // Verify webhook signature
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error('STRIPE_WEBHOOK_SECRET not configured');
      return res.status(500).send('Webhook secret not configured');
    }

    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err: any) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log(`Received Stripe webhook: ${event.type}`);

  // Handle the event
  try {
    switch (event.type) {
      case 'payment_intent.succeeded':
        await handlePaymentIntentSucceeded(event.data.object as Stripe.PaymentIntent);
        break;
        
      case 'payment_intent.payment_failed':
        await handlePaymentIntentFailed(event.data.object as Stripe.PaymentIntent);
        break;
        
      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return res.json({ received: true });
  } catch (error) {
    console.error('Webhook handler error:', error);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

/**
 * Handle successful payment intent
 * Exported so it can be called from other routes (e.g., confirm-payment-intent)
 */
export async function handlePaymentIntentSucceeded(paymentIntent: Stripe.PaymentIntent) {
  console.log('Payment succeeded:', paymentIntent.id);
  console.log('Payment intent metadata:', JSON.stringify(paymentIntent.metadata, null, 2));
  
  try {
    // Get order ID and type from metadata
    const { orderId, fulfillmentType, type, orderType } = paymentIntent.metadata;
    
    console.log('Order ID from metadata:', orderId);
    console.log('Order type from metadata:', type);
    console.log('Fulfillment type from metadata:', fulfillmentType);
    
    if (!orderId) {
      console.error('❌ Missing order ID in payment intent metadata');
      console.error('❌ Payment intent metadata:', JSON.stringify(paymentIntent.metadata, null, 2));
      throw new Error('Missing order ID in payment intent metadata');
    }

    // Handle premium orders (MUSEUM QUALITY and OG)
    if (type === 'PREMIUM_ORDER') {
      const { PremiumOrder } = await import('../models');
      const premiumOrder = await PremiumOrder.findById(orderId);
      
      if (!premiumOrder) {
        console.error('❌ Premium order not found in database for orderId:', orderId);
        throw new Error(`Premium order not found in database: ${orderId}`);
      }

      // Update premium order payment status
      premiumOrder.paymentStatus = 'PAID';
      premiumOrder.status = PremiumOrderStatus.PROCESSING;
      premiumOrder.stripePaymentIntentId = paymentIntent.id;
      await premiumOrder.save();

      console.log('✅ Premium order payment status updated to PAID');
      console.log('✅ Premium order status updated to PROCESSING');
      console.log(`📦 Premium order type: ${premiumOrder.orderType}`);
      console.log(`👤 Customer: ${premiumOrder.customerName} (${premiumOrder.customerEmail})`);
      
      // Premium orders go to admin panel - no Printify integration
      return;
    }

    // Retrieve regular order details from database
    const order = await getOrder(orderId);
    if (!order) {
      console.error('❌ Order not found in database for orderId:', orderId);
      throw new Error(`Order not found in database: ${orderId}`);
    }

    console.log('Processing payment success for order:', paymentIntent.id);
    console.log('Order from database:', {
      id: order.id,
      customerEmail: order.customerEmail,
      imageUrl: order.imageUrl?.substring(0, 50) + '...',
      size: order.size,
    });

    // Update payment status
    await updateOrderPaymentStatus(orderId, 'PAID', paymentIntent.id);
    console.log('✅ Payment status updated to PAID');

    // Handle different fulfillment types
    if (fulfillmentType === 'PRINTIFY_AUTOMATIC') {
      // Send to Printify for canvas prints using catalog blueprint
      console.log('🚀 Sending canvas print order to Printify...');
      
      try {
        // Get image URL from order
        const imageUrl = order.imageUrl;
        if (!imageUrl) {
          console.error('❌ Missing image URL for order:', order.id);
          throw new Error(`Missing image URL for order: ${order.id}`);
        }
        
        // Parse canvas size and clean it
        const rawSize = order.size;
        const canvasSize = rawSize.replace(/['"]/g, '').replace(' x ', 'x').replace(/"/g, '');
        
        console.log('📝 Processing Printify order:', {
          imageUrl: imageUrl.substring(0, 50) + '...',
          canvasSize,
          orderId: order.id,
        });
        
        // Extract name parts
        const nameParts = order.customerName.split(' ');
        const firstName = nameParts[0] || '';
        const lastName = nameParts.slice(1).join(' ') || '';
        
        console.log('🏠 Shipping address:', {
          firstName,
          lastName,
          email: order.customerEmail,
          phone: order.customerPhone,
          city: order.shippingCity,
          state: order.shippingState,
          country: order.shippingCountry,
        });
        
        // Step 1: Crop image to match canvas aspect ratio
        console.log('✂️  Cropping image to match canvas aspect ratio...');
        const croppedImage = await cropImageForCanvas(imageUrl, canvasSize);
        console.log(`✅ Image cropped: ${croppedImage.originalSize.width}x${croppedImage.originalSize.height} → ${croppedImage.croppedSize.width}x${croppedImage.croppedSize.height}`);
        
        // Step 2: Upload cropped image to Printify
        console.log('📤 Uploading cropped image to Printify...');
        const { printifyService } = await import('../lib/printifyService');
        
        // Try buffer upload first, with retry logic
        let imageUploadResult: PrintifyImageUpload | null = null;
        let uploadAttempts = 0;
        const maxRetries = 3;
        
        while (uploadAttempts < maxRetries && !imageUploadResult) {
          try {
            if (uploadAttempts > 0) {
              console.log(`🔄 Retry attempt ${uploadAttempts}/${maxRetries - 1}...`);
              await new Promise(resolve => setTimeout(resolve, 1000 * uploadAttempts)); // Exponential backoff
            }
            
            imageUploadResult = await printifyService.uploadImageFromBuffer(croppedImage.buffer, `order-${paymentIntent.id}-${canvasSize}.png`);
            console.log('✅ Image uploaded to Printify:', imageUploadResult.id);
            break; // Success, exit retry loop
          } catch (uploadError: any) {
            uploadAttempts++;
            console.error(`❌ Upload attempt ${uploadAttempts} failed:`, uploadError.message);
            
            if (uploadAttempts >= maxRetries && !imageUploadResult) {
              // Final attempt failed - try using URL upload instead
              console.log('⚠️ Buffer upload failed after retries, trying URL upload instead...');
              try {
                // Save buffer to file and upload via URL
                const fs = await import('fs');
                const path = await import('path');
                const tempFilePath = path.join(__dirname, '../../uploads', `temp-${Date.now()}-${canvasSize}.png`);
                fs.writeFileSync(tempFilePath, croppedImage.buffer);
                
                // Upload via URL (Printify can download from our server)
                const tempUrl = `${getBaseUrl()}/api/gallery/serve/${path.basename(tempFilePath)}`;
                imageUploadResult = await printifyService.uploadImageFromUrl(tempUrl, `order-${paymentIntent.id}-${canvasSize}.png`);
                console.log('✅ Image uploaded to Printify via URL:', imageUploadResult.id);
                
                // Clean up temp file after a delay
                setTimeout(() => {
                  try {
                    if (fs.existsSync(tempFilePath)) {
                      fs.unlinkSync(tempFilePath);
                      console.log('🧹 Cleaned up temp file:', tempFilePath);
                    }
                  } catch (cleanupError) {
                    console.warn('⚠️ Failed to cleanup temp file:', cleanupError);
                  }
                }, 60000); // Delete after 1 minute
                
                break; // Success with URL upload
              } catch (urlUploadError: any) {
                console.error('❌ URL upload also failed:', urlUploadError.message);
                throw new Error(`Failed to upload image to Printify after all retries: ${uploadError.message}`);
              }
            }
          }
        }
        
        if (!imageUploadResult) {
          throw new Error('Failed to upload image to Printify after all retries and fallback methods');
        }

        // Step 3: Create product from catalog blueprint
        console.log('🎨 Creating product from catalog blueprint...');
        console.log(`📋 Using ${PRINTIFY_CONFIG.PRODUCT_TITLE} (Blueprint ${PRINTIFY_CONFIG.BLUEPRINT_ID}, Provider: ${PRINTIFY_CONFIG.PROVIDER_NAME})`);
        
        // Get variant ID for the canvas size
        const canvasVariant = getCanvasVariant(canvasSize);
        
        if (!canvasVariant) {
          console.error(`❌ Unsupported canvas size: ${canvasSize}`);
          throw new Error(`Unsupported canvas size: ${canvasSize}`);
        }

        const variantId = canvasVariant.variantId;
        console.log(`📐 Canvas: ${canvasSize} (${canvasVariant.orientation}) → Variant ID: ${variantId}`);

        const product = await printifyService.createProductFromBlueprint({
          title: `AI Pet Art - ${canvasSize} Canvas`,
          description: `Custom AI-generated pet art on premium ${canvasSize} matte canvas (1.25" depth).`,
          blueprintId: PRINTIFY_CONFIG.BLUEPRINT_ID,
          printProviderId: PRINTIFY_CONFIG.PRINT_PROVIDER_ID,
          variantIds: [variantId],
          printAreas: {
            front: imageUploadResult.id,
          },
        });
        console.log('✅ Product created:', product.id);

        // Step 4: Create order in Printify
        console.log('🛒 Creating order in Printify...');
        console.log(`📦 Quantity: ${order.quantity} canvas(es)`);
        const printifyOrder = await printifyService.createOrder({
          externalId: `stripe_${paymentIntent.id}`,
          productId: product.id,
          variantId,
          quantity: order.quantity,
          customerInfo: {
            firstName,
            lastName,
            email: order.customerEmail,
            phone: order.customerPhone || '',
            address: {
              line1: order.shippingLine1,
              line2: order.shippingLine2 || undefined,
              city: order.shippingCity,
              state: order.shippingState,
              postalCode: order.shippingPostalCode,
              country: order.shippingCountry,
            },
          },
        });
        
        console.log('✅ Printify order created:', printifyOrder.id);
        console.log('📦 Status:', printifyOrder.status);
        console.log('🎉 Order ready for manual approval in Printify dashboard!');
        
        // Map Printify status to our order status
        // Printify statuses: pending, in_production, shipped, delivered, cancelled, failed
        let orderStatus = 'SUBMITTED'; // Default: order submitted to Printify
        if (printifyOrder.status === 'in_production') {
          orderStatus = 'PROCESSING';
        } else if (printifyOrder.status === 'shipped') {
          orderStatus = 'SHIPPED';
        } else if (printifyOrder.status === 'delivered') {
          orderStatus = 'DELIVERED';
        } else if (printifyOrder.status === 'cancelled') {
          orderStatus = 'CANCELLED';
        } else if (printifyOrder.status === 'failed') {
          orderStatus = 'FAILED';
        }
        
        // Update order with Printify details
        await updateOrderWithPrintify(order.id, {
          printifyOrderId: printifyOrder.id,
          productId: product.id,
          variantId,
          status: orderStatus as any,
        });
        
        console.log(`✅ Order status updated to: ${orderStatus}`);
        
      } catch (error: any) {
        console.error('❌ Failed to create Printify order:', error);
        console.error('❌ Error details:', {
          message: error.message,
          stack: error.stack,
          orderId: order.id,
          imageUrl: order.imageUrl?.substring(0, 50) + '...',
        });
        throw error; // Re-throw to be caught by caller
      }
      
    } else if (fulfillmentType === 'MANUAL') {
      // Add to manual fulfillment queue
      console.log('📋 Order requires manual fulfillment (clothing)');
      // Order will appear in admin dashboard
    }

    // TODO: Create order record in database
    // TODO: Send confirmation email
    
  } catch (error: any) {
    console.error('❌ Error processing payment success:', error);
    console.error('❌ Error details:', {
      message: error.message,
      stack: error.stack,
      paymentIntentId: paymentIntent.id,
    });
    throw error; // Re-throw to be caught by caller
  }
}

/**
 * Handle failed payment intent
 */
async function handlePaymentIntentFailed(paymentIntent: Stripe.PaymentIntent) {
  console.log('Payment failed:', paymentIntent.id);
  console.log('Failure reason:', paymentIntent.last_payment_error?.message);
  
  // TODO: Update order status to FAILED
  // TODO: Send failure notification
}

export default router;

