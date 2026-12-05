import express from 'express';
import multer from 'multer';
import os from 'os';
import { AdminSettings } from '../models';
import { authenticateAdmin } from '../middleware/auth';
import { AuthenticatedRequest } from '../lib/firebaseAdmin';
import { uploadImageToR2 } from '../lib/cloudflareR2';

// Helper function to get base URL (same as galleryRoutes)
function getBaseUrl(): string {
  const correctProductionUrl = process.env.API_BASE_URL || 'http://localhost:3001';
  
  if (process.env.NODE_ENV === 'production') {
    return correctProductionUrl;
  }
  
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

// Configure multer for style image uploads (in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit for style images
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

/**
 * Upload style image to R2
 * POST /api/admin-settings/upload-style-image
 */
router.post('/upload-style-image', authenticateAdmin, upload.single('image'), async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.user?.uid;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    // Generate unique filename
    const timestamp = Date.now();
    const random = Math.random().toString(36).substr(2, 9);
    const fileName = `style-${timestamp}-${random}.jpg`;
    const key = `style-images/${fileName}`;

    // Upload to R2
    const result = await uploadImageToR2(
      req.file.buffer,
      fileName,
      req.file.mimetype || 'image/jpeg',
      key
    );

    // Build R2 proxy URL (for authentication)
    const baseUrl = getBaseUrl();
    const r2ProxyUrl = `${baseUrl}/api/gallery/r2/${encodeURIComponent(fileName)}?key=${encodeURIComponent(key)}`;

    console.log(`✅ Style image uploaded to R2: ${key}`);

    return res.json({
      success: true,
      data: {
        url: r2ProxyUrl,
        key: result.key,
        publicUrl: result.publicUrl,
      },
    });
  } catch (error: any) {
    console.error('Error uploading style image:', error);
    return res.status(500).json({
      error: 'Failed to upload style image',
      details: error.message,
    });
  }
});

/**
 * GET /api/admin-settings/:type
 * Get admin settings by type (pricing, styles, exclusiveStyles, categories)
 * Public route - doesn't require authentication (read-only)
 */
router.get('/:type', async (req, res) => {
  try {
    const { type } = req.params;

    if (!['pricing', 'styles', 'exclusiveStyles', 'categories'].includes(type)) {
      return res.status(400).json({ error: 'Invalid settings type' });
    }

    // Check if MongoDB is connected
    if (!AdminSettings.db.readyState || AdminSettings.db.readyState !== 1) {
      console.warn('⚠️ MongoDB not connected, returning null for admin settings');
      return res.json({
        success: true,
        data: null, // Frontend will use defaults
      });
    }

    const settings = await AdminSettings.findOne({ type }).lean();

    if (!settings) {
      // Return empty/default data if settings don't exist
      return res.json({
        success: true,
        data: null, // Frontend will use defaults
      });
    }

    return res.json({
      success: true,
      data: settings.data,
      updatedAt: settings.updatedAt,
      updatedBy: settings.updatedBy,
    });
  } catch (error) {
    console.error('Get admin settings error:', error);
    // Return null instead of error to prevent frontend issues
    return res.json({
      success: true,
      data: null, // Frontend will use defaults
    });
  }
});

/**
 * PUT /api/admin-settings/:type
 * Update admin settings by type (requires admin authentication)
 */
router.put('/:type', authenticateAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { type } = req.params;
    const { data } = req.body;
    const userId = req.user?.uid;

    if (!['pricing', 'styles', 'exclusiveStyles', 'categories'].includes(type)) {
      return res.status(400).json({ error: 'Invalid settings type' });
    }

    if (!data) {
      return res.status(400).json({ error: 'Data is required' });
    }

    // Upsert settings (create if doesn't exist, update if exists)
    const settings = await AdminSettings.findOneAndUpdate(
      { type },
      {
        type,
        data,
        updatedAt: new Date(),
        updatedBy: userId,
      },
      {
        new: true,
        upsert: true,
      }
    );

    return res.json({
      success: true,
      data: settings.data,
      updatedAt: settings.updatedAt,
      updatedBy: settings.updatedBy,
    });
  } catch (error) {
    console.error('Update admin settings error:', error);
    return res.status(500).json({
      error: 'Failed to update admin settings',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/admin-settings
 * Get all admin settings (requires admin authentication)
 */
router.get('/', authenticateAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const allSettings = await AdminSettings.find({}).sort({ type: 1 });

    const settingsMap: { [key: string]: any } = {};
    allSettings.forEach((setting) => {
      settingsMap[setting.type] = {
        data: setting.data,
        updatedAt: setting.updatedAt,
        updatedBy: setting.updatedBy,
      };
    });

    return res.json({
      success: true,
      data: settingsMap,
    });
  } catch (error) {
    console.error('Get all admin settings error:', error);
    return res.status(500).json({
      error: 'Failed to get admin settings',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;

