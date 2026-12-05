// Load environment variables FIRST before any other imports
import dotenv from 'dotenv';
import path from 'path';

// Load .env file from backend directory (use absolute path)
const envPath = path.resolve(process.cwd(), '.env');
dotenv.config({ path: envPath });

import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';

// Import routes (after dotenv is loaded)
import galleryRoutes from './routes/galleryRoutes';
import imageGenerationRoutes from './routes/imageGenerationRoutes';
import orderRoutes from './routes/orderRoutes';
import printifyRoutes from './routes/printifyRoutes';
import stripeRoutes from './routes/stripeRoutes';
import userRoutes from './routes/userRoutes';
import webhookRoutes from './routes/webhookRoutes';
import stripeWebhookRoutes from './routes/webhookRoutes_stripe';
import creatorsSpaceRoutes from './routes/creatorsSpaceRoutes';
import addressRoutes from './routes/addressRoutes';
import adminRoutes from './routes/adminRoutes';
import adminSettingsRoutes from './routes/adminSettingsRoutes';
import premiumOrderRoutes from './routes/premiumOrderRoutes';
import appStoreRoutes from './routes/appStoreRoutes';
// Notifications disabled - import notificationRoutes from './routes/notificationRoutes';

// Import MongoDB connection
import { connectToMongoDB, disconnectFromMongoDB } from './lib/mongodb';

const app = express();
const PORT = parseInt(process.env.PORT || '3001', 10);

// Trust proxy (important for ngrok and rate limiting)
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || '0');
if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a nonnegative integer');
}
app.set('trust proxy', trustProxyHops || false);

// Security middleware - Disable CSP for development to allow React Native image loading
app.use(helmet({
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:", "http:"],
    },
  } : false, // Disable CSP in development
  crossOriginResourcePolicy: { policy: "cross-origin" }, // Allow cross-origin resource loading
}));

// Native clients do not use browser CORS. Browser clients use the configured origin.
app.use(cors({
  origin: process.env.FRONTEND_URL || (process.env.NODE_ENV !== 'production'),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api', limiter);

// Webhooks (MUST be before body parsing for Stripe to get raw body)
app.use('/webhooks/stripe', stripeWebhookRoutes);
app.use('/webhooks', webhookRoutes);

// Body parsing middleware (after webhooks to preserve raw body for Stripe)
// Increased limit to 50mb for base64 image uploads via JSON
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Compression middleware
app.use(compression());

// Logging middleware
morgan.token('path', req => req.url?.split('?')[0]);
app.use(morgan(':method :path :status :response-time ms'));

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
  });
});

// API routes
app.use('/api/users', userRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/generate', imageGenerationRoutes);
app.use('/api/printify', printifyRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/stripe', stripeRoutes);
app.use('/api/premium-orders', premiumOrderRoutes);
app.use('/api/creators-space', creatorsSpaceRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin-settings', adminSettingsRoutes);
app.use('/api/address', addressRoutes);
app.use('/api/appstore', appStoreRoutes);
// Notifications disabled - app.use('/api/notifications', notificationRoutes);

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    message: 'Pet Art Backend API',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      printify: '/api/printify',
      orders: '/api/orders',
      webhooks: '/webhooks',
    },
    documentation: 'https://github.com/your-repo/pet-art-backend',
  });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  
  // Don't leak error details in production
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  res.status(err.status || 500).json({
    error: isDevelopment ? err.message : 'Internal server error',
    ...(isDevelopment && { stack: err.stack }),
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Endpoint not found',
    path: req.originalUrl,
    method: req.method,
  });
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('Received SIGINT, shutting down gracefully...');
  await disconnectFromMongoDB();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('Received SIGTERM, shutting down gracefully...');
  await disconnectFromMongoDB();
  process.exit(0);
});

// Start server
async function startServer() {
  try {
    // Try to connect to MongoDB (non-blocking - server can start even if MongoDB is down)
    connectToMongoDB().then(() => {
      console.log('✅ Database connected successfully');
    }).catch((error) => {
      console.warn('⚠️ MongoDB connection failed (server will continue):', error.message);
      console.warn('⚠️ Some features may not work, but static file serving will still work');
    });

    // Email service removed - using Stripe for all communications

    // Start the server - listen on all interfaces (0.0.0.0) to allow network connections
    // Render.com and other cloud platforms will set PORT automatically
    app.listen(PORT, '0.0.0.0', () => {
      const apiBaseUrl = process.env.API_BASE_URL || `http://localhost:${PORT}`;
      
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`📊 Health check: ${apiBaseUrl}/health`);
      console.log(`📚 API documentation: ${apiBaseUrl}/`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      
      if (process.env.NODE_ENV === 'production') {
        console.log(`🌐 Production API URL: ${apiBaseUrl}`);
      } else {
        // In development, show local network IP for mobile device access
        const os = require('os');
        const networkInterfaces = os.networkInterfaces();
        let localIP = 'localhost';
        for (const interfaceName in networkInterfaces) {
          const addresses = networkInterfaces[interfaceName];
          for (const addr of addresses || []) {
            if (addr.family === 'IPv4' && !addr.internal && addr.address.startsWith('192.168.')) {
              localIP = addr.address;
              break;
            }
          }
          if (localIP !== 'localhost') break;
        }
        if (localIP !== 'localhost') {
          console.log(`🔌 Server accessible at http://${localIP}:${PORT}`);
        }
      }
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Start the server
startServer();

export default app;
