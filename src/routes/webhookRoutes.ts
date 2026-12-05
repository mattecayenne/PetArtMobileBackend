import { authenticateAdmin } from '../middleware/auth';
import crypto from 'crypto';
import express from 'express';
import { Order, WebhookEvent } from '../models';

const router = express.Router();

/**
 * Verify Printify webhook signature
 * @param payload - Raw request body
 * @param signature - Signature from headers
 * @param secret - Webhook secret
 * @returns boolean
 */
function verifyWebhookSignature(payload: Buffer, signature: string, secret: string): boolean {
  const claimed = /^sha256=([a-f0-9]{64})$/i.exec(signature);
  if (!claimed) return false;

  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  return crypto.timingSafeEqual(Buffer.from(claimed[1], 'hex'), expected);
}

/**
 * POST /webhooks/printify
 * Handle Printify webhook events
 */
router.post('/printify', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const secret = process.env.PRINTIFY_WEBHOOK_SECRET?.trim();
    if (!secret) return res.status(503).json({ error: 'Webhook is unavailable' });

    const signature = req.get('x-pfy-signature');
    if (!Buffer.isBuffer(req.body) || !signature || !verifyWebhookSignature(req.body, signature, secret)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    const event = JSON.parse(req.body.toString('utf8'));
    const { event: eventType, resource } = event;

    console.log(`Received Printify webhook: ${eventType}`, { resourceId: resource?.id });

    // Store webhook event in database
    await WebhookEvent.create({
      printifyId: resource?.id || 'unknown',
      eventType,
      payload: event,
      processed: false,
    });

    // Process the webhook event
    await processWebhookEvent(eventType, resource);

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Webhook processing error:', error);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

/**
 * Process webhook event based on event type
 * @param eventType - Type of webhook event
 * @param resource - Event resource data
 */
async function processWebhookEvent(eventType: string, resource: any): Promise<void> {
  try {
    switch (eventType) {
      case 'order:created':
        await handleOrderCreated(resource);
        break;
      
      case 'order:updated':
        await handleOrderUpdated(resource);
        break;
      
      case 'order:fulfilled':
        await handleOrderFulfilled(resource);
        break;
      
      case 'order:failed':
        await handleOrderFailed(resource);
        break;
      
      case 'order:cancelled':
        await handleOrderCancelled(resource);
        break;
      
      default:
        console.log(`Unhandled webhook event type: ${eventType}`);
    }

    // Mark webhook event as processed
    await WebhookEvent.updateMany(
      {
        printifyId: resource?.id || 'unknown',
        eventType,
        processed: false,
      },
      { processed: true, processedAt: new Date() }
    );
  } catch (error) {
    console.error(`Error processing webhook event ${eventType}:`, error);
    throw error;
  }
}

/**
 * Handle order created event
 * @param resource - Order resource data
 */
async function handleOrderCreated(resource: any): Promise<void> {
  console.log('Order created in Printify:', resource.id);
  
  // Find local order by Printify order ID
  const order = await Order.findOne({ printifyOrderId: resource.id });

  if (order) {
    // Map Printify status to our status
    const printifyStatus = resource.status || 'pending';
    const mappedStatus = mapPrintifyStatus(printifyStatus);
    
    // Update order status
    await Order.findByIdAndUpdate(
      order._id,
      { status: mappedStatus },
      { new: true }
    );

    console.log(`Updated local order ${order._id.toString()} status to ${mappedStatus} (Printify: ${printifyStatus})`);
  }
}

/**
 * Handle order updated event
 * @param resource - Order resource data
 */
async function handleOrderUpdated(resource: any): Promise<void> {
  console.log('Order updated in Printify:', resource.id);
  
  // Find local order by Printify order ID
  const order = await Order.findOne({ printifyOrderId: resource.id });

  if (order) {
    // Update order with latest data from Printify
    const updateData: any = {};
    
    if (resource.status) {
      updateData.status = mapPrintifyStatus(resource.status);
    }
    
    if (resource.tracking) {
      updateData.trackingNumber = resource.tracking.number;
      updateData.trackingUrl = resource.tracking.url;
    }

    await Order.findByIdAndUpdate(
      order._id,
      updateData,
      { new: true }
    );

    console.log(`Updated local order ${order._id.toString()} with Printify data`);
  }
}

/**
 * Handle order fulfilled event
 * @param resource - Order resource data
 */
async function handleOrderFulfilled(resource: any): Promise<void> {
  console.log('Order fulfilled in Printify:', resource.id);
  
  // Find local order by Printify order ID
  const order = await Order.findOne({ printifyOrderId: resource.id });

  if (order) {
    // Update order status to shipped
    await Order.findByIdAndUpdate(
      order._id,
      { 
        status: 'SHIPPED',
        shippedAt: new Date(),
        trackingNumber: resource.tracking?.number,
        trackingUrl: resource.tracking?.url,
      },
      { new: true }
    );

    // Send shipping notification email (handled by Stripe)
    if (resource.tracking?.number) {
      console.log(`Order ${order._id.toString()} shipped with tracking: ${resource.tracking.number}`);
      // Stripe handles shipping notifications automatically
    }
  }
}

/**
 * Handle order failed event
 * @param resource - Order resource data
 */
async function handleOrderFailed(resource: any): Promise<void> {
  console.log('Order failed in Printify:', resource.id);
  
  // Find local order by Printify order ID
  const order = await Order.findOne({ printifyOrderId: resource.id });

  if (order) {
    // Update order status to failed
    await Order.findByIdAndUpdate(
      order._id,
      { status: 'FAILED' },
      { new: true }
    );

    // Send failure notification to admin (handled by Stripe)
    console.log(`Order ${order._id.toString()} failed: ${resource.failure_reason || 'Unknown reason'}`);
    // Stripe handles failure notifications automatically
  }
}

/**
 * Handle order cancelled event
 * @param resource - Order resource data
 */
async function handleOrderCancelled(resource: any): Promise<void> {
  console.log('Order cancelled in Printify:', resource.id);
  
  // Find local order by Printify order ID
  const order = await Order.findOne({ printifyOrderId: resource.id });

  if (order) {
    // Update order status to cancelled
    await Order.findByIdAndUpdate(
      order._id,
      { status: 'CANCELLED' },
      { new: true }
    );

    console.log(`Updated order ${order._id.toString()} status to CANCELLED`);
  }
}

/**
 * Map Printify status to local status
 * @param printifyStatus - Printify order status
 * @returns Local order status
 */
function mapPrintifyStatus(printifyStatus: string): string {
  const statusMap: { [key: string]: string } = {
    'pending': 'SUBMITTED', // Order submitted to Printify
    'submitted': 'SUBMITTED',
    'in_production': 'PROCESSING', // Being printed
    'processing': 'PROCESSING',
    'shipped': 'SHIPPED',
    'delivered': 'DELIVERED',
    'failed': 'FAILED',
    'cancelled': 'CANCELLED',
  };

  return statusMap[printifyStatus.toLowerCase()] || 'SUBMITTED';
}

/**
 * GET /webhooks/printify/events
 * Get webhook events for debugging
 */
router.get('/printify/events', authenticateAdmin, async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const [events, total] = await Promise.all([
      WebhookEvent.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      WebhookEvent.countDocuments(),
    ]);

    res.json({
      success: true,
      data: {
        events,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error('Get webhook events error:', error);
    res.status(500).json({
      error: 'Failed to fetch webhook events',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;
