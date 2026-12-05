import { getPrintifyVariantMapping } from './imageUpload';
import { printifyService } from './printifyService';

interface PrintifyOrderData {
  imageUrl: string;
  canvasSize: string;
  quality: 'standard' | 'premium';
  quantity: number;
  customerInfo: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: {
      line1: string;
      line2?: string;
      city: string;
      state: string;
      postalCode: string;
      country: string;
    };
  };
  externalOrderId: string;
}

interface PrintifyVariantMapping {
  productId: string; // Printify uses string IDs
  variantId: number;
}

/**
 * Create a Printify order for canvas printing
 * This is called after successful Stripe payment
 */
export async function createPrintifyCanvasOrder(data: PrintifyOrderData) {
  try {
    console.log('Creating Printify order for canvas print...');
    console.log('Order data:', {
      canvasSize: data.canvasSize,
      quality: data.quality,
      quantity: data.quantity,
      customerEmail: data.customerInfo.email,
    });
    
    // Get Printify variant mapping
    const { productId, variantId } = getPrintifyVariantMapping(data.canvasSize, data.quality) as PrintifyVariantMapping;
    
    console.log('📐 Printify variant mapping:', { 
      canvasSize: data.canvasSize, 
      quality: data.quality,
      productId, 
      variantId 
    });
    
    // Create Printify order
    const printifyOrder = await printifyService.createOrder({
      externalId: data.externalOrderId,
      productId: productId.toString(), // Convert to string for Printify API
      variantId: variantId, // Keep as number (Printify expects number)
      quantity: data.quantity,
      customerInfo: data.customerInfo,
    });
    
    console.log('Printify order created successfully:', printifyOrder.id);
    
    return {
      success: true,
      printifyOrderId: printifyOrder.id,
      status: printifyOrder.status,
      trackingNumber: printifyOrder.tracking?.number,
      trackingUrl: printifyOrder.tracking?.url,
    };
    
  } catch (error) {
    console.error('Error creating Printify order:', error);
    throw new Error(`Failed to create Printify order: ${error}`);
  }
}

/**
 * Handle Printify webhook updates
 * Called when Printify updates order status (shipping, tracking, etc.)
 */
export async function handlePrintifyWebhook(webhookData: any) {
  try {
    const { event, resource } = webhookData;
    
    console.log(`Received Printify webhook: ${event} for order ${resource?.id}`);
    
    switch (event) {
      case 'order:created':
        // Order created in Printify
        console.log('Order created in Printify');
        break;
        
      case 'order:updated':
        // Order updated (status changes, etc.)
        console.log('Order updated in Printify');
        if (resource.status === 'shipped' && resource.tracking) {
          console.log('Order shipped with tracking:', resource.tracking.number);
        }
        break;
        
      case 'order:fulfilled':
        // Order fulfilled (printed and ready to ship)
        console.log('Order fulfilled');
        break;
        
      case 'order:failed':
        // Order failed
        console.error('Order failed in Printify');
        break;
        
      case 'order:cancelled':
        // Order cancelled
        console.log('Order cancelled in Printify');
        break;
    }
    
    return { success: true };
    
  } catch (error) {
    console.error('Error handling Printify webhook:', error);
    throw error;
  }
}

