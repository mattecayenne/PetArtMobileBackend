import { verifyFirebaseToken } from '../lib/firebaseAdmin';
/**
 * Image Generation Routes
 * Handles GPT-Image 1 API requests from frontend
 */

import express, { Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import { GPTImageRequest, gptImageService } from '../lib/gptImageService';

const router = express.Router();
router.use(verifyFirebaseToken);

// Configure multer for image uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../../uploads/temp');
    const fs = require('fs');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'pet-' + uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accept image files only
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

/**
 * Generate pet art using GPT-Image 1
 * POST /api/generate/image
 * 
 * Body (JSON):
 * - prompt: string (required)
 * - style?: 'cartoon' | 'fantasy' | 'realistic' | 'anime' | 'oil painting' | 'digital art'
 * - size?: '1024x1024' | '1536x1024' | '1024x1536' | 'auto' (GPT-Image 1 supported sizes)
 * - background?: 'transparent' | 'opaque' | 'auto'
 * - quality?: 'high' | 'medium' | 'low' | 'auto'
 * - outputFormat?: 'png' | 'jpeg' | 'webp'
 * - referencedImage?: string (base64 encoded image or data URI)
 * 
 * OR
 * 
 * Body (multipart/form-data):
 * - prompt: string (required)
 * - style?: string
 * - size?: string
 * - background?: string
 * - quality?: string
 * - outputFormat?: string
 * - image: File (optional - pet photo)
 */
router.post('/image', upload.single('image'), async (req: Request, res: Response) => {
  try {
    const { prompt, style, size, background, quality, outputFormat } = req.body;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Prompt is required',
      });
    }

    // Determine referenced image source
    let referencedImage: string | undefined;
    let referencedImagePath: string | undefined;

    if (req.file) {
      // Image uploaded via multipart/form-data
      referencedImagePath = req.file.path;
      console.log('📸 Received image file:', req.file.filename);
    } else if (req.body.referencedImage) {
      // Base64 encoded image or data URI
      referencedImage = req.body.referencedImage;
      console.log('📸 Received referenced image (base64/data URI)');
    }

    // Build request
    const request: GPTImageRequest = {
      prompt: prompt.trim(),
      ...(referencedImage && { referencedImage }),
      ...(referencedImagePath && { referencedImagePath }),
      style: style as any,
      size: size as any,
      background: background as any,
      quality: quality as any,
      outputFormat: outputFormat as any,
    };

    console.log('🎨 Generating pet art with GPT-Image 1...');
    console.log('   Style:', style || 'default');
    console.log('   Size:', size || '1024x1024');
    console.log('   Has reference image:', !!(referencedImage || referencedImagePath));

    // Generate image
    const result = await gptImageService.generatePetArt(request);

    // Clean up uploaded file if it exists
    if (referencedImagePath && req.file) {
      const fs = require('fs');
      try {
        fs.unlinkSync(referencedImagePath);
        console.log('🧹 Cleaned up temporary image file');
      } catch (error) {
        console.error('⚠️ Failed to clean up temp file:', error);
      }
    }

    console.log('📋 Generation result:', {
      success: result.success,
      hasImageUrl: !!result.imageUrl,
      error: result.error,
      imageUrlLength: result.imageUrl?.length
    });

    if (result.success && result.imageUrl) {
      console.log('✅ Image generation successful');
      return res.json({
        success: true,
        data: {
          imageUrl: result.imageUrl,
          usage: result.usage,
        },
      });
    } else {
      console.error('❌ Image generation failed:', result.error || 'No image URL returned');
      const errorMessage = result.error || 'Failed to generate image';
      console.error('❌ Error details:', {
        message: errorMessage,
        hasError: !!result.error,
        errorType: typeof result.error,
      });
      return res.status(500).json({
        success: false,
        error: errorMessage,
        details: typeof result.error === 'object' ? JSON.stringify(result.error) : undefined,
      });
    }
  } catch (error: any) {
    console.error('❌ Image generation route error:', error);
    console.error('❌ Error stack:', error.stack);
    console.error('❌ Error details:', {
      message: error.message,
      name: error.name,
      code: error.code,
      response: error.response ? {
        status: error.response.status,
        data: error.response.data,
      } : undefined,
    });
    
    // Clean up uploaded file if it exists
    if (req.file?.path) {
      const fs = require('fs');
      try {
        fs.unlinkSync(req.file.path);
      } catch (cleanupError) {
        console.error('⚠️ Failed to clean up temp file:', cleanupError);
      }
    }

    const errorMessage = error.message || 'Internal server error';
    const errorDetails = error.response?.data || (typeof error === 'object' ? JSON.stringify(error) : String(error));

    return res.status(500).json({
      success: false,
      error: errorMessage,
      details: errorDetails,
    });
  }
});

export default router;

