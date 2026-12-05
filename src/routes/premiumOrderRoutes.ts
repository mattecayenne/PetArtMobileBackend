import express from 'express';
import { PremiumOrder, PremiumOrderType, PremiumOrderStatus } from '../models';
import { authenticateAdmin } from '../middleware/auth';

const router = express.Router();

/**
 * GET /api/premium-orders
 * Get all premium orders (admin only)
 */
router.get('/', authenticateAdmin, async (req, res) => {
  try {
    const { archived, status, orderType, page = 1, limit = 50 } = req.query;
    
    const query: any = {};
    if (archived !== undefined) {
      query.archived = archived === 'true';
    }
    if (status) {
      query.status = status;
    }
    if (orderType) {
      query.orderType = orderType;
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [orders, total] = await Promise.all([
      PremiumOrder.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .exec(),
      PremiumOrder.countDocuments(query),
    ]);

    return res.json({
      success: true,
      data: {
        orders: orders.map((order) => ({
          id: (order._id as any).toString(),
          orderType: order.orderType,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          customerPhone: order.customerPhone,
          shippingLine1: order.shippingLine1,
          shippingLine2: order.shippingLine2,
          shippingCity: order.shippingCity,
          shippingState: order.shippingState,
          shippingPostalCode: order.shippingPostalCode,
          shippingCountry: order.shippingCountry,
          imageUrl: order.imageUrl,
          prompt: order.prompt,
          totalAmount: order.totalAmount,
          currency: order.currency,
          stripePaymentIntentId: order.stripePaymentIntentId,
          paymentStatus: order.paymentStatus,
          status: order.status,
          trackingNumber: order.trackingNumber,
          trackingUrl: order.trackingUrl,
          trackingProvider: order.trackingProvider,
          archived: order.archived,
          adminNotes: order.adminNotes,
          createdAt: order.createdAt.toISOString(),
          updatedAt: order.updatedAt.toISOString(),
          shippedAt: order.shippedAt?.toISOString(),
          deliveredAt: order.deliveredAt?.toISOString(),
        })),
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total,
          pages: Math.ceil(total / Number(limit)),
        },
      },
    });
  } catch (error: any) {
    console.error('Get premium orders error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch premium orders',
      details: error.message,
    });
  }
});

/**
 * GET /api/premium-orders/:orderId
 * Get a single premium order (admin only)
 */
router.get('/:orderId', authenticateAdmin, async (req, res) => {
  try {
    const order = await PremiumOrder.findById(req.params.orderId);
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found',
      });
    }

    return res.json({
      success: true,
      data: {
        id: (order._id as any).toString(),
        orderType: order.orderType,
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        customerPhone: order.customerPhone,
        shippingLine1: order.shippingLine1,
        shippingLine2: order.shippingLine2,
        shippingCity: order.shippingCity,
        shippingState: order.shippingState,
        shippingPostalCode: order.shippingPostalCode,
        shippingCountry: order.shippingCountry,
        imageUrl: order.imageUrl,
        prompt: order.prompt,
        totalAmount: order.totalAmount,
        currency: order.currency,
        stripePaymentIntentId: order.stripePaymentIntentId,
        paymentStatus: order.paymentStatus,
        status: order.status,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        trackingProvider: order.trackingProvider,
        archived: order.archived,
        adminNotes: order.adminNotes,
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
        shippedAt: order.shippedAt?.toISOString(),
        deliveredAt: order.deliveredAt?.toISOString(),
      },
    });
  } catch (error: any) {
    console.error('Get premium order error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch premium order',
      details: error.message,
    });
  }
});

/**
 * PUT /api/premium-orders/:orderId
 * Update a premium order (admin only)
 */
router.put('/:orderId', authenticateAdmin, async (req, res) => {
  try {
    const {
      status,
      trackingNumber,
      trackingUrl,
      trackingProvider,
      adminNotes,
      archived,
    } = req.body;

    const updateData: any = {};
    if (status) updateData.status = status;
    if (trackingNumber !== undefined) updateData.trackingNumber = trackingNumber;
    if (trackingUrl !== undefined) updateData.trackingUrl = trackingUrl;
    if (trackingProvider !== undefined) updateData.trackingProvider = trackingProvider;
    if (adminNotes !== undefined) updateData.adminNotes = adminNotes;
    if (archived !== undefined) updateData.archived = archived;

    // Set shippedAt when status changes to SHIPPED
    if (status === PremiumOrderStatus.SHIPPED && !updateData.shippedAt) {
      updateData.shippedAt = new Date();
    }

    // Set deliveredAt when status changes to DELIVERED
    if (status === PremiumOrderStatus.DELIVERED && !updateData.deliveredAt) {
      updateData.deliveredAt = new Date();
    }

    const order = await PremiumOrder.findByIdAndUpdate(
      req.params.orderId,
      updateData,
      { new: true }
    );

    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found',
      });
    }

    return res.json({
      success: true,
      data: {
        id: (order._id as any).toString(),
        orderType: order.orderType,
        status: order.status,
        trackingNumber: order.trackingNumber,
        trackingUrl: order.trackingUrl,
        trackingProvider: order.trackingProvider,
        archived: order.archived,
        adminNotes: order.adminNotes,
        updatedAt: order.updatedAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error('Update premium order error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update premium order',
      details: error.message,
    });
  }
});

/**
 * DELETE /api/premium-orders/:orderId
 * Delete a premium order (admin only)
 */
router.delete('/:orderId', authenticateAdmin, async (req, res) => {
  try {
    const order = await PremiumOrder.findByIdAndDelete(req.params.orderId);

    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found',
      });
    }

    return res.json({
      success: true,
      message: 'Order deleted successfully',
    });
  } catch (error: any) {
    console.error('Delete premium order error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to delete premium order',
      details: error.message,
    });
  }
});

export default router;

