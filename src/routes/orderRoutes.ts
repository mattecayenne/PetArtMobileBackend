import { isAdmin, verifyAdmin } from '../lib/adminAuth';
import express from 'express';
import Joi from 'joi';
import mongoose from 'mongoose';
import { getUserOrders } from '../lib/orderService';
import { printifyService } from '../lib/printifyService';
import { Order, Product, AdminOrderTracking, User } from '../models';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';

const router = express.Router();
router.use(verifyFirebaseToken);

async function canAccessOrders(req: AuthenticatedRequest, ownerId: string | undefined): Promise<boolean> {
  const uid = req.user?.uid;
  if (!uid) return false;
  if (ownerId === uid) return true;
  if (ownerId) {
    const account = await User.findOne({ firebaseUid: uid }).select('_id');
    if (account?._id.toString() === ownerId) return true;
  }
  return isAdmin(uid);
}

// Validation schemas
const sendConfirmationSchema = Joi.object({
  orderId: Joi.string().required(),
});

/**
 * GET /api/orders/user/:userId
 * Get all orders for a specific user
 */
router.get('/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    if (!await canAccessOrders(req as AuthenticatedRequest, userId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const orders = await getUserOrders(userId);

    return res.json({
      success: true,
      data: orders.map(order => ({
        id: order._id ? order._id.toString() : (order as any).id,
        printifyOrderId: order.printifyOrderId,
        imageUrl: order.imageUrl,
        size: order.size,
        quantity: order.quantity,
        price: order.price,
        status: order.status,
        paymentStatus: order.paymentStatus,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
        shippingAddress: {
          line1: order.shippingLine1,
          line2: order.shippingLine2,
          city: order.shippingCity,
          state: order.shippingState,
          postalCode: order.shippingPostalCode,
          country: order.shippingCountry,
        },
      })),
    });
  } catch (error) {
    console.error('Get user orders error:', error);
    return res.status(500).json({
      error: 'Failed to fetch user orders',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/orders/:orderId/send-confirmation-email
 * Resend order confirmation email (now handled by Stripe)
 */
router.post('/:orderId/send-confirmation-email', async (req, res) => {
  try {
    const { orderId } = req.params;
    const { error } = sendConfirmationSchema.validate({ orderId });
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    // Get order from database
    const order = await Order.findById(orderId);
    
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (!await canAccessOrders(req as AuthenticatedRequest, order.userId?.toString())) {
      return res.status(404).json({ error: 'Order not found' });
    }
    
    let product = null;
    if (order.productId) {
      product = await Product.findById(order.productId);
    }

    // Stripe handles email confirmations automatically
    return res.json({
      success: true,
      message: 'Order confirmation is handled automatically by Stripe',
      orderId: order.id,
    });
  } catch (error) {
    console.error('Send confirmation email error:', error);
    return res.status(500).json({
      error: 'Failed to process confirmation request',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/orders/:orderId
 * Get order details
 */
router.get('/:orderId', async (req, res) => {
  try {
    const { orderId } = req.params;
    
    const order = await Order.findById(orderId);
    
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (!await canAccessOrders(req as AuthenticatedRequest, order.userId?.toString())) {
      return res.status(404).json({ error: 'Order not found' });
    }
    
    let product = null;
    if (order.productId) {
      product = await Product.findById(order.productId);
    }

    return res.json({
      success: true,
      data: {
        id: order._id.toString(),
        printifyOrderId: order.printifyOrderId,
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        customerPhone: order.customerPhone,
        product: product ? {
          id: product._id.toString(),
          title: product.title,
          description: product.description,
          imageUrl: product.imageUrl,
        } : null,
        imageUrl: order.imageUrl,
        size: order.size,
        quality: order.quality,
        quantity: order.quantity,
        price: order.price,
        status: order.status,
        paymentStatus: order.paymentStatus,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        shippingAddress: {
          line1: order.shippingLine1,
          line2: order.shippingLine2 || undefined,
          city: order.shippingCity,
          state: order.shippingState,
          postalCode: order.shippingPostalCode,
          country: order.shippingCountry,
        },
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
      },
    });
  } catch (error) {
    console.error('Get order error:', error);
    return res.status(500).json({
      error: 'Failed to fetch order',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/orders
 * Get all orders with pagination
 */
router.get('/', verifyAdmin, async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const status = req.query.status as string;
    const skip = (page - 1) * limit;

    const query = status ? { status: status.toUpperCase() } : {};

    const [orders, total] = await Promise.all([
      Order.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      Order.countDocuments(query),
    ]);

    // Get products for orders
    const productIds = orders.filter(o => o.productId).map(o => o.productId!);
    const products = await Product.find({ _id: { $in: productIds } });
    const productMap = new Map(products.map(p => [p._id.toString(), p]));

    return res.json({
      success: true,
      data: {
        orders: orders.map((order) => {
          const product = order.productId ? productMap.get(order.productId) : null;
          return {
            id: order._id.toString(),
            printifyOrderId: order.printifyOrderId,
            customerName: order.customerName,
            customerEmail: order.customerEmail,
            productTitle: product?.title || 'N/A',
            imageUrl: order.imageUrl,
            size: order.size,
            quality: order.quality,
            quantity: order.quantity,
            price: order.price,
            status: order.status,
            paymentStatus: order.paymentStatus,
            trackingNumber: order.trackingNumber,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
          };
        }),
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error('Get orders error:', error);
    return res.status(500).json({
      error: 'Failed to fetch orders',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * PUT /api/orders/:orderId/status
 * Update order status
 */
router.put('/:orderId/status', verifyAdmin, async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status, trackingNumber, trackingUrl } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'Status is required' });
    }

    const validStatuses = ['PENDING', 'SUBMITTED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'FAILED', 'CANCELLED'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updateData: any = { status };
    
    if (trackingNumber) {
      updateData.trackingNumber = trackingNumber;
    }
    
    if (trackingUrl) {
      updateData.trackingUrl = trackingUrl;
    }

    if (status === 'SHIPPED') {
      updateData.shippedAt = new Date();
    }

    if (status === 'DELIVERED') {
      updateData.deliveredAt = new Date();
    }

    const order = await Order.findByIdAndUpdate(
      orderId,
      updateData,
      { new: true }
    );
    
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // Send shipping notification if order is shipped (handled by Stripe)
    if (status === 'SHIPPED' && trackingNumber) {
      console.log(`Order ${order._id.toString()} shipped with tracking: ${trackingNumber}`);
      // Stripe handles shipping notifications automatically
    }

    return res.json({
      success: true,
      data: {
        id: order._id.toString(),
        status: order.status,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
      },
    });
  } catch (error) {
    console.error('Update order status error:', error);
    return res.status(500).json({
      error: 'Failed to update order status',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/orders/:orderId/cancel
 * Cancel an order
 */
router.post('/:orderId/cancel', async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (!await canAccessOrders(req as AuthenticatedRequest, order.userId?.toString())) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.status === 'CANCELLED') {
      return res.status(400).json({ error: 'Order is already cancelled' });
    }

    if (order.status === 'SHIPPED' || order.status === 'DELIVERED') {
      return res.status(400).json({ error: 'Cannot cancel shipped or delivered order' });
    }

    // Cancel order in Printify if it exists
    if (order.printifyOrderId) {
      try {
        await printifyService.cancelOrder(order.printifyOrderId);
      } catch (error) {
        console.error('Failed to cancel order in Printify:', error);
        // Continue with local cancellation even if Printify fails
      }
    }

    // Update order status
    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      { status: 'CANCELLED' },
      { new: true }
    );

    if (!updatedOrder) {
      return res.status(404).json({ error: 'Order not found' });
    }

    return res.json({
      success: true,
      data: {
        id: updatedOrder._id.toString(),
        status: updatedOrder.status,
      },
      message: 'Order cancelled successfully',
    });
  } catch (error) {
    console.error('Cancel order error:', error);
    return res.status(500).json({
      error: 'Failed to cancel order',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/orders/sync-printify-status
 * Sync order status from Printify for all orders with printifyOrderId
 * This can be called periodically (e.g., via cron job) to update order statuses
 */
router.post('/sync-printify-status', verifyAdmin, async (req, res) => {
  try {
    // Get all orders with Printify order IDs that are not in final states
    const orders = await Order.find({
      printifyOrderId: { $exists: true, $ne: null },
      status: { $nin: ['DELIVERED', 'CANCELLED', 'FAILED'] },
    }).limit(50); // Limit to 50 orders per sync to avoid rate limits

    console.log(`📦 Syncing ${orders.length} orders from Printify...`);

    const results = {
      updated: 0,
      errors: 0,
      skipped: 0,
    };

    for (const order of orders) {
      try {
        if (!order.printifyOrderId) {
          results.skipped++;
          continue;
        }

        // Fetch order status from Printify
        const printifyOrder = await printifyService.getOrder(order.printifyOrderId);

        // Map Printify status to our status
        const statusMap: { [key: string]: string } = {
          'pending': 'SUBMITTED',
          'submitted': 'SUBMITTED',
          'in_production': 'PROCESSING',
          'processing': 'PROCESSING',
          'shipped': 'SHIPPED',
          'delivered': 'DELIVERED',
          'cancelled': 'CANCELLED',
          'failed': 'FAILED',
        };

        const newStatus = statusMap[printifyOrder.status?.toLowerCase() || ''] || order.status;

        // Update order if status changed
        const updateData: any = {};
        let needsUpdate = false;

        if (newStatus !== order.status) {
          updateData.status = newStatus;
          needsUpdate = true;
        }

        // Update tracking info if available
        if (printifyOrder.tracking) {
          if (printifyOrder.tracking.number && printifyOrder.tracking.number !== order.trackingNumber) {
            updateData.trackingNumber = printifyOrder.tracking.number;
            needsUpdate = true;
          }
          if (printifyOrder.tracking.url && printifyOrder.tracking.url !== order.trackingUrl) {
            updateData.trackingUrl = printifyOrder.tracking.url;
            needsUpdate = true;
          }

          // Set shippedAt if status changed to SHIPPED
          if (newStatus === 'SHIPPED' && !order.shippedAt) {
            updateData.shippedAt = new Date();
            needsUpdate = true;
          }
        }

        // Set deliveredAt if status changed to DELIVERED
        if (newStatus === 'DELIVERED' && !order.deliveredAt) {
          updateData.deliveredAt = new Date();
          needsUpdate = true;
        }

        if (needsUpdate) {
          await Order.findByIdAndUpdate(order._id, updateData, { new: true });
          results.updated++;
          console.log(`✅ Updated order ${order._id.toString()}: ${order.status} → ${newStatus}`);
        } else {
          results.skipped++;
        }
      } catch (error: any) {
        console.error(`❌ Error syncing order ${order._id.toString()}:`, error.message);
        results.errors++;
      }
    }

    return res.json({
      success: true,
      data: {
        synced: orders.length,
        updated: results.updated,
        skipped: results.skipped,
        errors: results.errors,
      },
    });
  } catch (error) {
    console.error('Sync Printify status error:', error);
    return res.status(500).json({
      error: 'Failed to sync Printify order statuses',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/orders/:orderId/sync-printify
 * Sync a specific order's status from Printify
 */
router.post('/:orderId/sync-printify', verifyAdmin, async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (!order.printifyOrderId) {
      return res.status(400).json({ error: 'Order does not have a Printify order ID' });
    }

    // Fetch order status from Printify
    const printifyOrder = await printifyService.getOrder(order.printifyOrderId);

    // Map Printify status to our status
    const statusMap: { [key: string]: string } = {
      'pending': 'SUBMITTED',
      'submitted': 'SUBMITTED',
      'in_production': 'PROCESSING',
      'processing': 'PROCESSING',
      'shipped': 'SHIPPED',
      'delivered': 'DELIVERED',
      'cancelled': 'CANCELLED',
      'failed': 'FAILED',
    };

    const newStatus = statusMap[printifyOrder.status?.toLowerCase() || ''] || order.status;

    // Update order
    const updateData: any = { status: newStatus };

    if (printifyOrder.tracking) {
      if (printifyOrder.tracking.number) {
        updateData.trackingNumber = printifyOrder.tracking.number;
      }
      if (printifyOrder.tracking.url) {
        updateData.trackingUrl = printifyOrder.tracking.url;
      }

      if (newStatus === 'SHIPPED' && !order.shippedAt) {
        updateData.shippedAt = new Date();
      }
    }

    if (newStatus === 'DELIVERED' && !order.deliveredAt) {
      updateData.deliveredAt = new Date();
    }

    const updatedOrder = await Order.findByIdAndUpdate(orderId, updateData, { new: true });

    if (!updatedOrder) {
      return res.status(404).json({ error: 'Order not found' });
    }

    return res.json({
      success: true,
      data: {
        id: updatedOrder._id.toString(),
        status: updatedOrder.status,
        printifyStatus: printifyOrder.status,
        trackingNumber: updatedOrder.trackingNumber,
        trackingUrl: updatedOrder.trackingUrl,
        shippedAt: updatedOrder.shippedAt,
        deliveredAt: updatedOrder.deliveredAt,
      },
    });
  } catch (error) {
    console.error('Sync Printify order error:', error);
    return res.status(500).json({
      error: 'Failed to sync Printify order status',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/orders/admin-tracking/:userId
 * Get admin-created order tracking for a user (user-facing endpoint)
 */
router.get('/admin-tracking/:userId', async (req: express.Request, res: express.Response) => {
  try {
    const { userId } = req.params;
    const firebaseUid = (req as AuthenticatedRequest).user?.uid;
    
    if (!firebaseUid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    // Users can only fetch their own order tracking
    if (userId !== firebaseUid) {
      return res.status(403).json({ error: 'Forbidden: You can only view your own orders' });
    }
    
    // Find user to get effective userId (Firebase UID or MongoDB _id)
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    
    if (!user) {
      // Even if user not found, check if there are orders with this userId directly
      // (in case admin created order with Firebase UID before user was fully synced)
      const directOrders = await AdminOrderTracking.find({
        userId: userId
      })
        .sort({ createdAt: -1 })
        .exec();
      
      if (directOrders.length > 0) {
        console.log(`✅ Found ${directOrders.length} orders directly matching userId ${userId}`);
        return res.json({
          success: true,
          data: directOrders.map(order => ({
            id: order._id.toString(),
            status: order.status,
            trackingUrl: order.trackingUrl,
            carrier: order.carrier,
            imageUrl: order.imageUrl,
            description: order.description,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
            shippedAt: order.shippedAt,
            deliveredAt: order.deliveredAt,
          })),
        });
      }
      
      return res.json({
        success: true,
        data: [], // Return empty array if user not found
      });
    }
    
    const effectiveUserId = user.firebaseUid || user._id.toString();
    
    // Get all admin-created order tracking entries for this user
    // Check both Firebase UID and MongoDB _id to handle cases where admin created order with either format
    // Also check the original userId parameter in case it matches directly
    const userIdsToCheck = [
      effectiveUserId,
      user.firebaseUid,
      user._id.toString(),
      userId, // Also check the original userId parameter
    ].filter(Boolean); // Remove any undefined/null values
    
    // Remove duplicates
    const uniqueUserIds = [...new Set(userIdsToCheck)];
    
    console.log(`🔍 Fetching orders for user. Checking userIds:`, uniqueUserIds);
    
    const orders = await AdminOrderTracking.find({
      userId: { $in: uniqueUserIds }
    })
      .sort({ createdAt: -1 })
      .exec();
    
    console.log(`✅ Found ${orders.length} orders for user ${userId}`);
    
    return res.json({
      success: true,
      data: orders.map(order => ({
        id: order._id.toString(),
        status: order.status,
        trackingUrl: order.trackingUrl,
        carrier: order.carrier,
        imageUrl: order.imageUrl,
        description: order.description,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
      })),
    });
  } catch (error) {
    console.error('Get admin order tracking error:', error);
    return res.status(500).json({
      error: 'Failed to fetch order tracking',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;
