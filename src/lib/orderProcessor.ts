import { Order } from '../models';
import { printifyService } from './printifyService';

/**
 * Process order after successful payment
 * Routes to Printify or manual fulfillment based on order type
 */
export async function processOrderAfterPayment(orderData: {
  paymentIntentId: string;
  items: any[];
  shippingInfo: any;
  customerInfo: any;
  fulfillmentType: 'PRINTIFY_AUTOMATIC' | 'MANUAL' | 'DIGITAL';
}) {
  try {
    // Determine fulfillment type based on items
    let fulfillmentType: 'PRINTIFY_AUTOMATIC' | 'MANUAL' | 'DIGITAL' = orderData.fulfillmentType;
    
    // Auto-detect fulfillment type from items
    if (!fulfillmentType) {
      const hasPhysicalItems = orderData.items.some((item: any) => item.type === 'print');
      const hasClothing = orderData.items.some((item: any) => item.type === 'print' && item.isClothing);
      
      if (hasClothing) {
        fulfillmentType = 'MANUAL';
      } else if (hasPhysicalItems) {
        fulfillmentType = 'PRINTIFY_AUTOMATIC';
      } else {
        fulfillmentType = 'DIGITAL';
      }
    }

    console.log(`Processing order with fulfillment type: ${fulfillmentType}`);

    // Handle different fulfillment types
    switch (fulfillmentType) {
      case 'PRINTIFY_AUTOMATIC':
        return await processPrintifyOrder(orderData);
      
      case 'MANUAL':
        return await processManualOrder(orderData);
      
      case 'DIGITAL':
        return await processDigitalOrder(orderData);
      
      default:
        throw new Error(`Unknown fulfillment type: ${fulfillmentType}`);
    }
  } catch (error) {
    console.error('Order processing error:', error);
    throw error;
  }
}

/**
 * Process Printify order for canvas prints
 */
async function processPrintifyOrder(orderData: any) {
  console.log('Processing Printify order...');

  try {
    // Map canvas size to Printify variant
    // This mapping should be configured in your Printify products
    const sizeToVariantMap: { [key: string]: number } = {
      '8x10': 12345, // Replace with actual Printify variant IDs
      '12x16': 12346,
      '16x20': 12347,
      '20x24': 12348,
      '24x36': 12349,
    };

    // Process each physical item
    for (const item of orderData.items.filter((item: any) => item.type === 'print')) {
      const canvasSize = item.options?.canvasSize || item.canvasSize;
      const variantId = sizeToVariantMap[canvasSize];

      if (!variantId) {
        console.error(`No Printify variant found for size: ${canvasSize}`);
        continue;
      }

      // Upload image to Printify
      console.log(`Uploading image to Printify: ${item.imageUrl}`);
      
      // Create Printify order
      const printifyOrder = await printifyService.createOrder({
        externalId: `${Date.now()}_${item.id}`,
        productId: item.printifyProductId || 'your-product-id', // Get from your Printify products
        variantId,
        quantity: item.quantity || 1,
        customerInfo: {
          firstName: orderData.customerInfo.name.split(' ')[0],
          lastName: orderData.customerInfo.name.split(' ').slice(1).join(' ') || '',
          email: orderData.customerInfo.email,
          phone: orderData.customerInfo.phone || '',
          address: orderData.shippingInfo,
        },
      });

      console.log(`Printify order created: ${printifyOrder.id}`);

      // Save order to database
      await Order.create({
        printifyOrderId: printifyOrder.id,
        customerEmail: orderData.customerInfo.email,
        customerName: orderData.customerInfo.name,
        customerPhone: orderData.customerInfo.phone,
        shippingLine1: orderData.shippingInfo.line1,
        shippingLine2: orderData.shippingInfo.line2,
        shippingCity: orderData.shippingInfo.city,
        shippingState: orderData.shippingInfo.state,
        shippingPostalCode: orderData.shippingInfo.postalCode,
        shippingCountry: orderData.shippingInfo.country,
        productId: item.productId,
        variantId,
        quantity: item.quantity || 1,
        price: item.price,
        quality: item.options?.quality || 'High Quality',
        size: canvasSize,
        imageUrl: item.imageUrl, // Add required imageUrl field
        status: 'PROCESSING',
        stripePaymentIntentId: orderData.paymentIntentId,
        paymentStatus: 'PAID',
      });
    }
  } catch (error) {
    console.error('Printify order processing error:', error);
    throw error;
  }
}

/**
 * Process manual order for clothing
 */
async function processManualOrder(orderData: any) {
  console.log('Processing manual order for clothing...');

  try {
    // Create order in database for manual fulfillment
    const order = await Order.create({
      customerEmail: orderData.customerInfo.email,
      customerName: orderData.customerInfo.name,
      customerPhone: orderData.customerInfo.phone,
      shippingLine1: orderData.shippingInfo.address?.line1 || orderData.shippingInfo.line1,
      shippingLine2: orderData.shippingInfo.address?.line2 || orderData.shippingInfo.line2,
      shippingCity: orderData.shippingInfo.address?.city || orderData.shippingInfo.city,
      shippingState: orderData.shippingInfo.address?.state || orderData.shippingInfo.state,
      shippingPostalCode: orderData.shippingInfo.address?.postalCode || orderData.shippingInfo.postalCode,
      shippingCountry: orderData.shippingInfo.address?.country || orderData.shippingInfo.country || 'US',
      productId: orderData.items[0].itemId,
      variantId: 0, // Not needed for manual orders
      quantity: orderData.items.reduce((sum: number, item: any) => sum + (item.quantity || 1), 0),
      price: orderData.items.reduce((sum: number, item: any) => sum + (item.price * (item.quantity || 1)), 0),
      quality: 'Standard',
      size: orderData.items[0].options?.size || '',
      imageUrl: orderData.items[0].imageUrl || orderData.items[0].image || '',
      status: 'PENDING',
      stripePaymentIntentId: orderData.paymentIntentId,
      paymentStatus: 'PAID',
    });

    console.log(`Manual order created in database: ${order._id.toString()}`);
    return order;
  } catch (error) {
    console.error('Manual order processing error:', error);
    throw error;
  }
}

/**
 * Process digital order (download)
 */
async function processDigitalOrder(orderData: any) {
  console.log('Processing digital order...');
  // Digital orders don't need fulfillment
  // Just send download link via email (handled by Stripe)
  return null;
}

export default { processOrderAfterPayment };

