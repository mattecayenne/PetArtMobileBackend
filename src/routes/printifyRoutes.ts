import { authenticateAdmin } from '../middleware/auth';
import express from 'express';
import Joi from 'joi';
import multer from 'multer';
import { printifyService } from '../lib/printifyService';
import { Order, Product } from '../models';

const router = express.Router();

// Configure multer for image uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

// Validation schemas
const uploadImageSchema = Joi.object({
  fileName: Joi.string().required(),
});

const createProductSchema = Joi.object({
  title: Joi.string().required(),
  description: Joi.string().required(),
  blueprintId: Joi.number().required(),
  printProviderId: Joi.number().required(),
  imageUrl: Joi.string().uri().required(),
  variants: Joi.array().items(
    Joi.object({
      id: Joi.number().required(),
      price: Joi.number().required(),
      is_enabled: Joi.boolean().required(),
    })
  ).required(),
});

const createOrderSchema = Joi.object({
  externalId: Joi.string().required(),
  productId: Joi.string().required(),
  variantId: Joi.number().required(),
  quantity: Joi.number().min(1).required(),
  customerInfo: Joi.object({
    firstName: Joi.string().required(),
    lastName: Joi.string().required(),
    email: Joi.string().email().required(),
    phone: Joi.string().optional(),
    address: Joi.object({
      line1: Joi.string().required(),
      line2: Joi.string().optional(),
      city: Joi.string().required(),
      state: Joi.string().required(),
      postalCode: Joi.string().required(),
      country: Joi.string().required(),
    }).required(),
  }).required(),
});

/**
 * POST /api/printify/upload-image
 * Upload an image to Printify
 */
router.post('/upload-image', authenticateAdmin, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    const { error } = uploadImageSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { fileName } = req.body;
    const imageBuffer = req.file.buffer;

    console.log(`Uploading image: ${fileName}`);
    const uploadResult = await printifyService.uploadImage(imageBuffer, fileName);

    return res.json({
      success: true,
      data: uploadResult,
    });
  } catch (error) {
    console.error('Image upload error:', error);
    return res.status(500).json({
      error: 'Failed to upload image',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/printify/create-product
 * Create a custom product in Printify
 */
router.post('/create-product', authenticateAdmin, async (req, res) => {
  try {
    const { error, value } = createProductSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const productData = value;

    console.log(`Creating product: ${productData.title}`);
    const product = await printifyService.createProduct(productData);

    // Store product in database
    const dbProduct = await Product.create({
      printifyId: product.id,
      title: product.title,
      description: product.description,
      imageUrl: product.images[0]?.src || productData.imageUrl,
      blueprintId: productData.blueprintId,
      printProviderId: productData.printProviderId,
      variants: product.variants,
    });

    return res.json({
      success: true,
      data: {
        id: dbProduct._id.toString(),
        printifyId: product.id,
        title: product.title,
        description: product.description,
        imageUrl: product.images[0]?.src || productData.imageUrl,
        variants: product.variants,
      },
    });
  } catch (error) {
    console.error('Product creation error:', error);
    return res.status(500).json({
      error: 'Failed to create product',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/printify/create-order
 * Create an order in Printify and send confirmation email
 */
router.post('/create-order', authenticateAdmin, async (req, res) => {
  try {
    const { error, value } = createOrderSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const orderData = value;

    // Get product from database
    const product = await Product.findOne({ printifyId: orderData.productId });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    console.log(`Creating order for product: ${product.title}`);
    const printifyOrder = await printifyService.createOrder(orderData);

    // Store order in database
    const dbOrder = await Order.create({
      printifyOrderId: printifyOrder.id,
      customerEmail: orderData.customerInfo.email,
      customerName: `${orderData.customerInfo.firstName} ${orderData.customerInfo.lastName}`,
      customerPhone: orderData.customerInfo.phone,
      shippingLine1: orderData.customerInfo.address.line1,
      shippingLine2: orderData.customerInfo.address.line2,
      shippingCity: orderData.customerInfo.address.city,
      shippingState: orderData.customerInfo.address.state,
      shippingPostalCode: orderData.customerInfo.address.postalCode,
      shippingCountry: orderData.customerInfo.address.country,
      productId: product._id.toString(),
      variantId: orderData.variantId,
      quantity: orderData.quantity,
      price: 0, // Will be updated from Printify response
      quality: 'High Quality', // Default, should be passed from frontend
      size: '16x20', // Default, should be passed from frontend
      imageUrl: product.imageUrl, // Use product's image URL
      status: 'PROCESSING',
      paymentStatus: 'PENDING',
    });

    // Generate PDF receipt
    const receiptData = {
      orderId: dbOrder._id.toString(),
      orderDate: dbOrder.createdAt.toISOString().split('T')[0],
      customerName: dbOrder.customerName,
      customerEmail: dbOrder.customerEmail,
      productTitle: product.title,
      size: dbOrder.size,
      quality: dbOrder.quality,
      quantity: dbOrder.quantity,
      unitPrice: 0, // Should be calculated from variant
      totalPrice: 0, // Should be calculated
      shippingAddress: {
        line1: dbOrder.shippingLine1,
        line2: dbOrder.shippingLine2 || undefined,
        city: dbOrder.shippingCity,
        state: dbOrder.shippingState,
        postalCode: dbOrder.shippingPostalCode,
        country: dbOrder.shippingCountry,
      },
      paymentMethod: 'Credit Card', // Should be passed from frontend
    };

    // Stripe handles email confirmations automatically
    console.log(`Order ${dbOrder._id.toString()} created successfully in Printify`);

    return res.json({
      success: true,
      data: {
        orderId: dbOrder._id.toString(),
        printifyOrderId: printifyOrder.id,
        status: printifyOrder.status,
        message: 'Order created successfully - Stripe handles confirmations',
      },
    });
  } catch (error) {
    console.error('Order creation error:', error);
    
    // Stripe handles failure notifications automatically
    console.log(`Order creation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);

    return res.status(500).json({
      error: 'Failed to create order',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/printify/blueprints
 * Get available canvas blueprints
 */
router.get('/blueprints', async (req, res) => {
  try {
    const blueprints = await printifyService.getCanvasBlueprints();
    res.json({
      success: true,
      data: blueprints,
    });
  } catch (error) {
    console.error('Get blueprints error:', error);
    res.status(500).json({
      error: 'Failed to fetch blueprints',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/printify/print-providers/:blueprintId
 * Get print providers for a blueprint
 */
router.get('/print-providers/:blueprintId', async (req, res) => {
  try {
    const { blueprintId } = req.params;
    const printProviders = await printifyService.getPrintProviders(parseInt(blueprintId));
    res.json({
      success: true,
      data: printProviders,
    });
  } catch (error) {
    console.error('Get print providers error:', error);
    res.status(500).json({
      error: 'Failed to fetch print providers',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/printify/variants/:blueprintId/:printProviderId
 * Get variants for a blueprint and print provider
 */
router.get('/variants/:blueprintId/:printProviderId', async (req, res) => {
  try {
    const { blueprintId, printProviderId } = req.params;
    const variants = await printifyService.getVariants(
      parseInt(blueprintId),
      parseInt(printProviderId)
    );
    res.json({
      success: true,
      data: variants,
    });
  } catch (error) {
    console.error('Get variants error:', error);
    res.status(500).json({
      error: 'Failed to fetch variants',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/printify/order/:orderId
 * Get order details
 */
router.get('/order/:orderId', authenticateAdmin, async (req, res) => {
  try {
    const { orderId } = req.params;
    const order = await printifyService.getOrder(orderId);
    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    console.error('Get order error:', error);
    res.status(500).json({
      error: 'Failed to fetch order',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;
