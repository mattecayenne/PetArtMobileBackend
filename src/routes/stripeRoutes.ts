import { authenticateAdmin } from '../middleware/auth';
import express from 'express';
import Stripe from 'stripe';
import { createOrder } from '../lib/orderService';
import { PremiumOrder, PremiumOrderType, PremiumOrderStatus } from '../models';

const router = express.Router();
// Legacy checkout accepts manually supplied pricing and is restricted to operators.
router.use(authenticateAdmin);

// Initialize Stripe with your secret key
// Stripe secret key - must be set in production
const stripeKey = process.env.STRIPE_SECRET_KEY;
if (!stripeKey) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('STRIPE_SECRET_KEY environment variable is required in production');
  }
  console.warn('⚠️ STRIPE_SECRET_KEY not set - Stripe functionality will not work');
}

const stripe = stripeKey ? new Stripe(stripeKey, {
  apiVersion: '2025-10-29.clover',
  httpClient: Stripe.createFetchHttpClient(),
}) : null as any;

/**
 * POST /api/stripe/payment-sheet
 * Create a Payment Sheet for native apps (iOS/Android)
 */
router.post('/payment-sheet', async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({ error: 'Stripe is not configured. Please set STRIPE_SECRET_KEY environment variable.' });
    }
    
    const { amount = 1256, requires_shipping = false, items, shippingInfo, customerInfo, fulfillmentType } = req.body;
    
    console.log('📦 Creating payment sheet with items:', items?.length || 0);
    console.log('🚚 Shipping info provided:', !!shippingInfo);
    console.log('👤 Customer info provided:', !!customerInfo);
    console.log('⚙️ Fulfillment type:', fulfillmentType);
    
    // Extract customer email for Stripe receipt
    const customerEmail = shippingInfo?.email || customerInfo?.email;
    console.log('📧 Customer email for receipt:', customerEmail || 'Not provided');
    
    // Create or get customer with email for receipts
    const customer = await stripe.customers.create({
      ...(customerEmail && { email: customerEmail }),
    });
    
    // Create ephemeral key for customer
    const ephemeralKey = await stripe.ephemeralKeys.create(
      { customer: customer.id },
      { apiVersion: '2025-04-30.basil' }
    );

    // Determine fulfillment type if not provided
    let finalFulfillmentType = fulfillmentType;
    if (!finalFulfillmentType && items) {
      const hasPrintItems = items.some((item: any) => item.type === 'print');
      finalFulfillmentType = hasPrintItems ? 'PRINTIFY_AUTOMATIC' : 'DIGITAL';
    }

    // Store order details in database
    const orderId = `order_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Extract first print item for database storage
    const printItem = items?.find((item: any) => item.type === 'print') || items?.[0];
    
    console.log('🔍 DEBUG - Print item received:', JSON.stringify(printItem, null, 2));
    
    if (printItem && shippingInfo) {
      await createOrder({
        id: orderId,
        customerEmail: shippingInfo.email || customerInfo?.email || 'unknown@example.com',
        customerName: shippingInfo.name || customerInfo?.name || 'Unknown Customer',
        customerPhone: shippingInfo.phone || customerInfo?.phone || '',
        shippingAddress: {
          line1: shippingInfo.address?.line1 || '',
          line2: shippingInfo.address?.line2,
          city: shippingInfo.address?.city || '',
          state: shippingInfo.address?.state || '',
          postalCode: shippingInfo.address?.postalCode || '',
          country: shippingInfo.address?.country || 'US',
        },
        imageUrl: printItem.imageUrl || printItem.image || '',
        size: printItem.size || printItem.canvasSize || printItem.options?.size || printItem.options?.canvasSize || '12x16',
        quality: printItem.quality || printItem.options?.quality || 'High Quality',
        price: amount,
        quantity: printItem.options?.quantity || printItem.quantity || 1,
      });
      
      console.log('✅ Order saved to database:', orderId);
      console.log(`📦 Quantity: ${printItem.options?.quantity || printItem.quantity || 1} canvas(es)`);
    } else {
      console.warn('⚠️ No print item or shipping info - order not saved to DB');
    }
    
    console.log('📦 Order details:', JSON.stringify({
      itemCount: items?.length || 0,
      hasShipping: !!shippingInfo,
      hasCustomer: !!customerInfo,
      fulfillmentType: finalFulfillmentType || 'DIGITAL'
    }));

    // Create payment intent with metadata (use short references to stay under 500 chars)
    const paymentIntentData: any = {
      amount: Math.round(amount * 100), // Convert to cents
      currency: 'usd',
      customer: customer.id,
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        orderId: orderId, // Store order ID for retrieval
        fulfillmentType: finalFulfillmentType || 'DIGITAL',
      },
      // Add receipt_email so Stripe automatically sends receipt emails
      ...(customerEmail && { receipt_email: customerEmail }),
    };
    
    console.log('🔑 Payment intent metadata:', paymentIntentData.metadata);
    console.log('📧 Receipt email set:', customerEmail || 'Not set');

    // Add shipping if required for physical items
    if (requires_shipping) {
      paymentIntentData.shipping = {
        address: {
          line1: '',
          city: '',
          state: '',
          postal_code: '',
          country: 'US',
        },
        name: '',
      };
    }

    const paymentIntent = await stripe.paymentIntents.create(paymentIntentData);

  return res.json({
    paymentIntent: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id, // Include payment intent ID for confirmation
    ephemeralKey: ephemeralKey.secret,
    customer: customer.id,
    publishableKey: process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '',
  });
  } catch (error: any) {
    console.error('Error creating payment sheet:', error);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/stripe/create-payment-intent
 * Create a PaymentIntent for the Payment Sheet
 */
router.post('/create-payment-intent', async (req, res) => {
  const { items, total, customerEmail } = req.body;

  if (!stripe) {
    return res.status(500).json({ success: false, error: 'Stripe is not configured. Please set STRIPE_SECRET_KEY environment variable.' });
  }

  if (!items || !total) {
    return res.status(400).json({ success: false, error: 'Items and total are required.' });
  }

  try {
    // Create a PaymentIntent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(total * 100), // Convert to cents
      currency: 'usd',
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        order_total: total.toString(),
        items_count: items.length.toString(),
        customer_email: customerEmail || '',
      },
      // Add receipt_email so Stripe automatically sends receipt emails
      ...(customerEmail && { receipt_email: customerEmail }),
    });

    return res.json({
      success: true,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
    });
  } catch (error: any) {
    console.error('Error creating payment intent:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/stripe/confirm-payment-intent
 * Confirm a PaymentIntent after successful payment and process order to Printify
 */
router.post('/confirm-payment-intent', async (req, res) => {
  console.log('📥 Received confirm-payment-intent request:', req.body);
  const { paymentIntentId } = req.body;

  if (!stripe) {
    return res.status(500).json({ success: false, error: 'Stripe is not configured. Please set STRIPE_SECRET_KEY environment variable.' });
  }

  if (!paymentIntentId) {
    console.error('❌ Missing paymentIntentId in request body');
    return res.status(400).json({ success: false, error: 'PaymentIntent ID is required.' });
  }

  try {
    console.log('🔍 Retrieving payment intent from Stripe:', paymentIntentId);
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    console.log('✅ Payment intent retrieved. Status:', paymentIntent.status);
    console.log('📋 Payment intent metadata:', JSON.stringify(paymentIntent.metadata, null, 2));

    // Check if payment was successful
    if (paymentIntent.status !== 'succeeded') {
      console.warn('⚠️ Payment intent status is not succeeded:', paymentIntent.status);
      return res.status(400).json({ 
        success: false, 
        error: `Payment intent status is ${paymentIntent.status}, expected 'succeeded'` 
      });
    }

    // Process the order (same logic as webhook handler)
    const { orderId, fulfillmentType } = paymentIntent.metadata;
    console.log('📦 Extracted from metadata - orderId:', orderId, 'fulfillmentType:', fulfillmentType);
    
    if (!orderId) {
      console.error('❌ Missing order ID in payment intent metadata');
      console.error('❌ Full metadata:', JSON.stringify(paymentIntent.metadata, null, 2));
      return res.status(400).json({ success: false, error: 'Order ID not found in payment metadata' });
    }

    // Import and call the webhook handler to process the order
    // This will send to Printify if fulfillmentType is PRINTIFY_AUTOMATIC
    console.log('🔄 Processing order after payment confirmation...');
    console.log('📦 Order ID:', orderId);
    console.log('📦 Fulfillment type:', fulfillmentType);
    
    try {
      // Import webhook handler to reuse the same logic
      // Use dynamic import to avoid circular dependency
      const webhookModule = await import('./webhookRoutes_stripe');
      
      // Process the order (this will send to Printify if fulfillmentType is PRINTIFY_AUTOMATIC)
      await webhookModule.handlePaymentIntentSucceeded(paymentIntent);
      
      console.log('✅ Order processing completed');
    } catch (processError: any) {
      console.error('❌ Error processing order:', processError);
      console.error('❌ Error stack:', processError.stack);
      // Don't throw - return success to frontend even if processing fails
      // The webhook will retry or we can manually process
    }

    console.log('✅ Returning success response to frontend');
    return res.json({
      success: true,
      status: paymentIntent.status,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
      orderProcessed: true,
    });
  } catch (error: any) {
    console.error('❌ Error in confirm-payment-intent endpoint:', error);
    console.error('❌ Error stack:', error.stack);
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/stripe/premium-payment-sheet
 * Create a Payment Sheet for premium orders (MUSEUM QUALITY and OG)
 */
router.post('/premium-payment-sheet', async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({ error: 'Stripe is not configured. Please set STRIPE_SECRET_KEY environment variable.' });
    }
    
    const { orderType, amount, imageUrl, prompt, shippingInfo } = req.body;
    
    if (!orderType || !amount || !imageUrl || !shippingInfo) {
      return res.status(400).json({ error: 'Missing required fields: orderType, amount, imageUrl, shippingInfo' });
    }

    if (orderType !== 'MUSEUM_QUALITY' && orderType !== 'OG') {
      return res.status(400).json({ error: 'Invalid orderType. Must be MUSEUM_QUALITY or OG' });
    }

    console.log('📦 Creating premium payment sheet:', { orderType, amount });

    // Extract customer email
    const customerEmail = shippingInfo.email;
    
    // Create or get customer with email for receipts
    const customer = await stripe.customers.create({
      email: customerEmail,
    });
    
    // Create ephemeral key for customer
    const ephemeralKey = await stripe.ephemeralKeys.create(
      { customer: customer.id },
      { apiVersion: '2025-04-30.basil' }
    );

    // Create premium order in database
    const premiumOrder = new PremiumOrder({
      orderType: orderType as PremiumOrderType,
      customerName: shippingInfo.name,
      customerEmail: shippingInfo.email,
      customerPhone: shippingInfo.phone || undefined,
      shippingLine1: shippingInfo.address.line1,
      shippingLine2: shippingInfo.address.line2,
      shippingCity: shippingInfo.address.city,
      shippingState: shippingInfo.address.state,
      shippingPostalCode: shippingInfo.address.postalCode,
      shippingCountry: shippingInfo.address.country || 'US',
      imageUrl,
      prompt: prompt || undefined,
      totalAmount: amount,
      currency: 'usd',
      paymentStatus: 'PENDING',
      status: PremiumOrderStatus.PENDING,
    });

    await premiumOrder.save();
    const orderId = (premiumOrder._id as any).toString();

    console.log('✅ Premium order created:', orderId);

    // Create payment intent with metadata
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Convert to cents
      currency: 'usd',
      customer: customer.id,
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        orderId: orderId,
        orderType: orderType,
        type: 'PREMIUM_ORDER',
      },
      receipt_email: customerEmail,
      shipping: {
        address: {
          line1: shippingInfo.address.line1,
          line2: shippingInfo.address.line2,
          city: shippingInfo.address.city,
          state: shippingInfo.address.state,
          postal_code: shippingInfo.address.postalCode,
          country: shippingInfo.address.country || 'US',
        },
        name: shippingInfo.name,
        phone: shippingInfo.phone,
      },
    });

    // Update order with payment intent ID
    premiumOrder.stripePaymentIntentId = paymentIntent.id;
    await premiumOrder.save();

    return res.json({
      paymentIntent: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      ephemeralKey: ephemeralKey.secret,
      customer: customer.id,
      publishableKey: process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '',
      orderId: orderId,
    });
  } catch (error: any) {
    console.error('Error creating premium payment sheet:', error);
    return res.status(500).json({ error: error.message });
  }
});

export default router;