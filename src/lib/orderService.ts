import { Order, User } from '../models';

function ensureGalleryKeyOnUrl(url: string): string {
  try {
    const parsedUrl = new URL(url);
    if (!parsedUrl.pathname.includes('/api/gallery/r2/')) {
      return url;
    }
    if (parsedUrl.searchParams.has('key')) {
      return url;
    }
    const pathMatch = parsedUrl.pathname.match(/\/api\/gallery\/r2\/([^?]+)/);
    if (pathMatch && pathMatch[1]) {
      const decodedFilename = decodeURIComponent(pathMatch[1]);
      const normalizedKey = decodedFilename.includes('/') ? decodedFilename : `gallery/${decodedFilename}`;
      parsedUrl.searchParams.set('key', normalizedKey);
      return parsedUrl.toString();
    }
  } catch {
    const pathMatch = url.match(/\/api\/gallery\/r2\/([^?]+)/);
    if (pathMatch && pathMatch[1] && !url.includes('key=')) {
      const decodedFilename = decodeURIComponent(pathMatch[1]);
      const normalizedKey = decodedFilename.includes('/') ? decodedFilename : `gallery/${decodedFilename}`;
      const separator = url.includes('?') ? '&' : '?';
      return `${url}${separator}key=${encodeURIComponent(normalizedKey)}`;
    }
  }
  return url;
}

function normalizeOrderImageUrl(imageUrl: string): string {
  if (!imageUrl) {
    return imageUrl;
  }

  let workingUrl = imageUrl.trim();

  if (workingUrl.includes('/api/gallery/r2/')) {
    workingUrl = ensureGalleryKeyOnUrl(workingUrl);
  }

  try {
    let parsedUrl = new URL(workingUrl);
    const legacyHost = process.env.LEGACY_IMAGE_HOST;
    const apiBaseUrl = process.env.API_BASE_URL;
    if (legacyHost && apiBaseUrl && parsedUrl.hostname === legacyHost) {
      parsedUrl = new URL(parsedUrl.pathname + parsedUrl.search + parsedUrl.hash, apiBaseUrl);
      workingUrl = parsedUrl.toString();
    }
    if (parsedUrl.searchParams.has('token')) {
      parsedUrl.searchParams.delete('token');
      workingUrl = parsedUrl.toString();
    }
  } catch {
    const tokenIndex = workingUrl.indexOf('token=');
    if (tokenIndex !== -1) {
      workingUrl = workingUrl.replace(/(\?|&)token=[^&]*/g, '').replace(/[?&]$/, '');
    }
  }

  return workingUrl;
}

export interface OrderData {
  id: string; // Will be used as external ID
  userId?: string; // Link to user for order tracking
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  shippingAddress: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  imageUrl: string;
  size: string;
  quality: string;
  price: number;
  quantity?: number;
  stripePaymentIntentId?: string;
}

/**
 * Create a new order in the database
 */
export async function createOrder(data: OrderData) {
  try {
    // If userId not provided, try to find or create user by email
    let userId = data.userId;
    if (!userId && data.customerEmail) {
      let user = await User.findOne({ email: data.customerEmail });
      
      if (!user) {
        user = await User.create({
          email: data.customerEmail,
          name: data.customerName,
        });
        console.log('✅ New user created for order:', user._id.toString());
      }
      
      userId = user._id.toString();
    }
    
    const sanitizedImageUrl = normalizeOrderImageUrl(data.imageUrl);

    if (sanitizedImageUrl !== data.imageUrl) {
      console.log('🔧 Normalized order image URL:', {
        original: data.imageUrl?.substring(0, 80),
        sanitized: sanitizedImageUrl.substring(0, 80),
      });
    }
    
    const order = await Order.create({
      _id: data.id,
      userId: userId,
      customerEmail: data.customerEmail,
      customerName: data.customerName,
      customerPhone: data.customerPhone || '',
      shippingLine1: data.shippingAddress.line1,
      shippingLine2: data.shippingAddress.line2,
      shippingCity: data.shippingAddress.city,
      shippingState: data.shippingAddress.state,
      shippingPostalCode: data.shippingAddress.postalCode,
      shippingCountry: data.shippingAddress.country,
      imageUrl: sanitizedImageUrl,
      size: data.size,
      quality: data.quality,
      price: data.price,
      quantity: data.quantity || 1,
      stripePaymentIntentId: data.stripePaymentIntentId,
      status: 'PENDING',
      paymentStatus: 'PENDING',
    });
    
    console.log('✅ Order created in database:', order._id.toString(), 'for user:', userId);
    return order;
  } catch (error) {
    console.error('❌ Failed to create order in database:', error);
    throw error;
  }
}

/**
 * Get order by ID
 */
export async function getOrder(orderId: string) {
  try {
    const order = await Order.findById(orderId);
    
    if (!order) {
      console.error('Order not found:', orderId);
      return null;
    }
    
    return order;
  } catch (error) {
    console.error('❌ Failed to get order from database:', error);
    throw error;
  }
}

/**
 * Update order with Printify details
 */
export async function updateOrderWithPrintify(
  orderId: string,
  printifyData: {
    printifyOrderId: string;
    productId?: string;
    variantId?: number;
    status?: string;
  }
) {
  try {
    const order = await Order.findByIdAndUpdate(
      orderId,
      {
        printifyOrderId: printifyData.printifyOrderId,
        productId: printifyData.productId,
        variantId: printifyData.variantId,
        status: printifyData.status || 'PROCESSING',
      },
      { new: true }
    );
    
    if (!order) {
      throw new Error('Order not found');
    }
    
    console.log('✅ Order updated with Printify details:', order._id.toString());
    return order;
  } catch (error) {
    console.error('❌ Failed to update order with Printify details:', error);
    throw error;
  }
}

/**
 * Update order payment status
 */
export async function updateOrderPaymentStatus(
  orderId: string,
  paymentStatus: 'PAID' | 'FAILED' | 'REFUNDED',
  stripePaymentIntentId?: string
) {
  try {
    const updateData: any = {
      paymentStatus,
    };
    if (stripePaymentIntentId) {
      updateData.stripePaymentIntentId = stripePaymentIntentId;
    }
    
    const order = await Order.findByIdAndUpdate(
      orderId,
      updateData,
      { new: true }
    );
    
    if (!order) {
      throw new Error('Order not found');
    }
    
    console.log(`✅ Order payment status updated to ${paymentStatus}:`, order._id.toString());
    return order;
  } catch (error) {
    console.error('❌ Failed to update order payment status:', error);
    throw error;
  }
}

/**
 * Get orders by user ID
 */
export async function getUserOrders(userId: string) {
  try {
    const orders = await Order.find({ userId })
      .sort({ createdAt: -1 })
      .exec();
    
    // Get products for orders
    const { Product } = await import('../models');
    const productIds = orders.filter(o => o.productId).map(o => o.productId!);
    const products = await Product.find({ _id: { $in: productIds } });
    const productMap = new Map(products.map(p => [p._id.toString(), p]));
    
    // Attach products to orders (for compatibility with existing code)
    const ordersWithProducts = orders.map(order => {
      const orderObj = order.toObject();
      return {
        ...orderObj,
        id: orderObj._id.toString(),
        _id: orderObj._id,
        product: order.productId ? productMap.get(order.productId) : null,
      };
    });
    
    console.log(`✅ Found ${orders.length} orders for user ${userId}`);
    return ordersWithProducts;
  } catch (error) {
    console.error('❌ Failed to get user orders from database:', error);
    throw error;
  }
}

/**
 * Get all orders (for admin dashboard)
 */
export async function getAllOrders(limit: number = 50, offset: number = 0) {
  try {
    const orders = await Order.find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(offset)
      .exec();
    
    return orders;
  } catch (error) {
    console.error('❌ Failed to get orders from database:', error);
    throw error;
  }
}

/**
 * Update order tracking information
 */
export async function updateOrderTracking(
  orderId: string,
  tracking: {
    trackingNumber?: string;
    trackingUrl?: string;
    status?: string;
  }
) {
  try {
    const updateData: any = {
      trackingNumber: tracking.trackingNumber,
      trackingUrl: tracking.trackingUrl,
    };
    
    if (tracking.status) {
      updateData.status = tracking.status;
    }
    
    if (tracking.status === 'SHIPPED') {
      updateData.shippedAt = new Date();
    }
    
    if (tracking.status === 'DELIVERED') {
      updateData.deliveredAt = new Date();
    }
    
    const order = await Order.findOneAndUpdate(
      { printifyOrderId: orderId },
      updateData,
      { new: true }
    );
    
    if (!order) {
      throw new Error('Order not found');
    }
    
    console.log('✅ Order tracking updated:', order._id.toString());
    return order;
  } catch (error) {
    console.error('❌ Failed to update order tracking:', error);
    throw error;
  }
}

