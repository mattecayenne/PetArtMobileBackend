import express, { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import https from 'https';
import os from 'os';
import path from 'path';
import { GeneratedImage, User, ArtPost } from '../models';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';
import { getR2ObjectStream, uploadImageToR2 } from '../lib/cloudflareR2';

const router = express.Router();

/**
 * Get the base URL for the backend
 * In production, use API_BASE_URL from environment variables
 * In development, auto-detect or use localhost
 */
function getBaseUrl(): string {
  // Always use the correct production URL for image serving
  // This ensures images are always served from the correct backend
  const correctProductionUrl = process.env.API_BASE_URL || 'http://localhost:3001';
  
  if (process.env.NODE_ENV === 'production') {
    // For image serving, always use the correct production URL
    // Even if API_BASE_URL is set to a different URL, we want images served from the correct backend
    console.log(`🌐 Using correct production URL for image serving: ${correctProductionUrl}`);
    return correctProductionUrl;
  }
  
  // In development, try to get from environment or auto-detect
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

const UPLOADS_DIR = path.join(__dirname, '../../uploads');

// Ensure uploads directory exists
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function ensureFilenameHasExtension(filename: string | null | undefined): string {
  const fallback = `image-${Date.now()}.png`;
  if (!filename) {
    return fallback;
  }
  if (filename.includes('.')) {
    return filename;
  }
  return `${filename}.png`;
}

function getFilenameFromKey(key: string | null | undefined): string | null {
  if (!key) return null;
  const segments = key.split('/');
  const last = segments[segments.length - 1];
  if (!last) return null;
  return ensureFilenameHasExtension(last);
}

function buildR2ProxyUrl(key: string, baseUrl?: string): string {
  const filename = getFilenameFromKey(key) || ensureFilenameHasExtension(null);
  const resolvedBase = baseUrl || getBaseUrl();
  return `${resolvedBase}/api/gallery/r2/${encodeURIComponent(filename)}?key=${encodeURIComponent(key)}`;
}

function normalizeImageUrl(imageUrl: string): string {
  if (!imageUrl) {
    return imageUrl;
  }

  const legacyHost = process.env.LEGACY_IMAGE_HOST;
  if (legacyHost) {
    try {
      const parsedUrl = new URL(imageUrl);
      if (parsedUrl.hostname === legacyHost) {
        imageUrl = new URL(parsedUrl.pathname + parsedUrl.search + parsedUrl.hash, getBaseUrl()).toString();
      }
    } catch {
      // Relative and data URLs are handled below.
    }
  }

  // Convert direct R2 URLs to proxy URLs so they can be authenticated
  if (imageUrl.includes('.r2.dev/')) {
    const parts = imageUrl.split('.r2.dev/');
    if (parts.length >= 2) {
      const key = parts.slice(1).join('.r2.dev/'); // Handle potential dots in remaining path
      if (key) {
        return buildR2ProxyUrl(key);
      }
    }
  }

  // Convert legacy proxy URLs without filename into new format
  if (imageUrl.includes('/api/gallery/r2') && !/\/api\/gallery\/r2\/[^?]+\?/.test(imageUrl)) {
    try {
      const parsedUrl = new URL(imageUrl);
      const key = parsedUrl.searchParams.get('key');
      if (key) {
        return buildR2ProxyUrl(key, parsedUrl.origin);
      }
    } catch (_urlErr) {
      const keyMatch = imageUrl.match(/key=([^&]+)/);
      if (keyMatch && keyMatch[1]) {
        const decoded = decodeURIComponent(keyMatch[1]);
        return buildR2ProxyUrl(decoded);
      }
    }
  }

  // Ensure proxy URLs always include the R2 key parameter
  if (imageUrl.includes('/api/gallery/r2/')) {
    try {
      const parsedUrl = new URL(imageUrl);
      if (!parsedUrl.searchParams.has('key')) {
        const [, rawFilename] = parsedUrl.pathname.split('/api/gallery/r2/');
        if (rawFilename) {
          const decodedFilename = decodeURIComponent(rawFilename);
          if (decodedFilename) {
            const normalizedKey = decodedFilename.includes('/') ? decodedFilename : `gallery/${decodedFilename}`;
            parsedUrl.searchParams.set('key', normalizedKey);
            return parsedUrl.toString();
          }
        }
      }
    } catch (_urlErr) {
      const filenameMatch = imageUrl.match(/\/api\/gallery\/r2\/([^?]+)/);
      if (filenameMatch && filenameMatch[1] && !imageUrl.includes('key=')) {
        const decodedFilename = decodeURIComponent(filenameMatch[1]);
        const normalizedKey = decodedFilename.includes('/') ? decodedFilename : `gallery/${decodedFilename}`;
        const separator = imageUrl.includes('?') ? '&' : '?';
        return `${imageUrl}${separator}key=${encodeURIComponent(normalizedKey)}`;
      }
    }
  }

  return imageUrl;
}

/**
 * Save image from URL or data URI to local uploads directory
 */
async function downloadAndSaveImage(imageUrl: string, filename: string): Promise<string> {
  const filePath = path.join(UPLOADS_DIR, filename);
  
  // Check if it's a data URI (base64 encoded image)
  if (imageUrl.startsWith('data:')) {
    try {
      console.log('📸 Detected data URI, decoding base64...');
      
      // Extract base64 data from data URI
      // Format: data:image/png;base64,<base64-data>
      const base64Match = imageUrl.match(/^data:image\/(\w+);base64,(.+)$/);
      
      if (!base64Match) {
        throw new Error('Invalid data URI format');
      }
      
      const [, imageType, base64Data] = base64Match;
      
      // Decode base64 to buffer
      const imageBuffer = Buffer.from(base64Data, 'base64');
      
      // Save buffer to file
      fs.writeFileSync(filePath, imageBuffer);
      
      console.log(`✅ Data URI image saved: ${filename} (${imageBuffer.length} bytes)`);
      return filePath;
    } catch (error: any) {
      console.error('❌ Failed to save data URI:', error);
      throw new Error(`Unable to save data URI: ${error.message}`);
    }
  }
  
  // Regular URL - download using HTTP/HTTPS
  return new Promise((resolve, reject) => {
    const protocol = imageUrl.startsWith('https') ? https : http;
    const file = fs.createWriteStream(filePath);

    protocol.get(imageUrl, (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download: ${response.statusCode}`));
        return;
      }

      response.pipe(file);

      file.on('finish', () => {
        file.close();
        resolve(filePath);
      });

      file.on('error', (err) => {
        fs.unlink(filePath, () => {}); // Delete partial file
        reject(err);
      });
    }).on('error', (err) => {
      fs.unlink(filePath, () => {}); // Delete partial file
      reject(err);
    });
  });
}

/**
 * Save a generated image to user's gallery
 * POST /api/gallery/images
 * Requires Firebase authentication token in Authorization header
 */
router.post('/images', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { imageUrl, prompt, imageSize } = req.body;

    const imageData = typeof imageUrl === 'string'
      ? /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(imageUrl)
      : null;
    if (!imageData) {
      return res.status(400).json({ error: 'A base64 PNG, JPEG, or WebP image is required' });
    }

    // Get Firebase UID from verified token
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ 
        error: 'Unauthorized: Invalid authentication token' 
      });
    }

    // Check MongoDB connection
    const mongoose = require('mongoose');
    if (!mongoose.connection || mongoose.connection.readyState !== 1) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const firebaseUid = req.user.uid;
    console.log(`📸 Saving image for Firebase UID: ${firebaseUid}`);

    // Download and save the image to persistent storage (Cloudflare R2 preferred, local fallback)
    const timestamp = Date.now();
    const random = Math.random().toString(36).substr(2, 9);
    const filename = `${firebaseUid}_${timestamp}_${random}.png`;
    
    let permanentImageUrl: string = imageUrl;
    const baseUrl = getBaseUrl();
    
    try {
      const imageBuffer = Buffer.from(imageData[2], 'base64');
      
      // Attempt to upload to Cloudflare R2 using deterministic key
      const r2Key = `gallery/${filename}`;
      try {
        const { key } = await uploadImageToR2(imageBuffer, filename, 'image/png', r2Key);
        if (key) {
          permanentImageUrl = buildR2ProxyUrl(key, baseUrl);
          console.log(`✅ Image uploaded to Cloudflare R2 with key: ${key}`);
        } else {
          // R2 not configured - fall back to local serve URL
          permanentImageUrl = `${baseUrl}/api/gallery/serve/${filename}`;
        }
      } catch (r2Error: any) {
        console.warn('⚠️ R2 upload failed, falling back to local storage:', r2Error.message);
        permanentImageUrl = `${baseUrl}/api/gallery/serve/${filename}`;
      }
      
      // Cache image locally (best-effort) for compatibility
      try {
        const localFilePath = path.join(UPLOADS_DIR, filename);
        fs.writeFileSync(localFilePath, imageBuffer);
        console.log(`✅ Cached image locally at: ${localFilePath}`);
      } catch (cacheError: any) {
        console.warn('⚠️ Failed to cache image locally:', cacheError.message);
      }
    } catch (downloadError: any) {
      console.error('❌ Failed to save image:', downloadError);
      console.error('❌ Error details:', {
        message: downloadError.message
      });
      return res.status(500).json({ error: 'Image could not be stored' });
    }

    // Save the generated image with permanent URL
    // Use Firebase UID as userId (for backward compatibility with existing schema)
    // Ensure we always use the Firebase UID string, not MongoDB ObjectId
    const generatedImage = await GeneratedImage.create({
      userId: firebaseUid, // Always use Firebase UID as string
      imageUrl: permanentImageUrl, // Store permanent URL
      prompt: prompt || undefined,
      imageSize: imageSize || '1024x1024',
    });
    
    console.log(`✅ Image saved to database with userId: ${firebaseUid} (type: ${typeof firebaseUid}), imageId: ${generatedImage._id}`);

    // Update user's art generation count
    // Get or create user - also check by email if firebaseUid not found
    let user = await User.findOne({ firebaseUid });
    if (!user && req.user?.email_verified === true && req.user.email) {
      // Try to find by email and link firebaseUid
      user = await User.findOne({ email: req.user.email, firebaseUid: null });
      if (user && !user.firebaseUid) {
        console.log(`🔄 Linking existing user ${user._id} (email: ${user.email}) to Firebase UID: ${firebaseUid}`);
        user.firebaseUid = firebaseUid;
        await user.save();
      }
    }
    if (!user) {
      user = await User.create({
        firebaseUid,
        email: req.user?.email || undefined,
        artGenerationsCount: 0,
      });
    } else {
      // Ensure email is set if available
      if (req.user?.email && !user.email) {
        user.email = req.user.email;
        await user.save();
      }
    }

    // Count actual gallery images (check both Firebase UID and MongoDB ObjectId for backward compatibility)
    const userIds = [firebaseUid];
    if (user) {
      userIds.push(user._id.toString());
    }
    const galleryCount = await GeneratedImage.countDocuments({ userId: { $in: userIds } });
    user.artGenerationsCount = galleryCount;
    await user.save();

    console.log(`✅ Image saved to gallery for Firebase UID ${firebaseUid}:`, generatedImage._id);
    console.log(`✅ User's art generation count updated to: ${galleryCount}`);

    return res.json({
      success: true,
      data: generatedImage,
    });
  } catch (error: any) {
    console.error('Error saving image to gallery:', error);
    return res.status(500).json({ 
      error: 'Failed to save image to gallery',
      details: error.message 
    });
  }
});

/**
 * Serve uploaded images
 * GET /api/gallery/serve/:filename
 * Requires Firebase authentication token in Authorization header
 * Verifies that the image belongs to the authenticated user
 */
router.get('/serve/:filename', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { filename } = req.params;
    
    // Get Firebase UID from verified token
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ 
        error: 'Unauthorized: Invalid authentication token' 
      });
    }

    const firebaseUid = req.user.uid;
    console.log('📸 Serving image request:', filename, 'for user:', firebaseUid);
    
    // Security: Only allow alphanumeric, underscore, dash, and dot
    if (!/^[\w\-\.]+$/.test(filename)) {
      console.error('❌ Invalid filename:', filename);
      return res.status(400).json({ error: 'Invalid filename' });
    }

    // Verify that the filename starts with the user's Firebase UID
    // OR check if the image is part of a public art post (for creators space)
    // Filename format: {firebaseUid}_{timestamp}_{random}.png
    const isOwnImage = filename.startsWith(firebaseUid + '_');
    
    if (!isOwnImage) {
      // Check if this image is part of a public art post
      // The imageUrl in ArtPost might be a full URL or just contain the filename
      // Check if there's an active art post with this image URL containing the filename
      try {
        const artPost = await ArtPost.findOne({
          imageUrl: { $regex: filename },
          isActive: true,
        }).exec();
        
        if (!artPost) {
          console.error('❌ Unauthorized: Image does not belong to user and is not in a public post', {
            filename,
            firebaseUid,
          });
          return res.status(403).json({ 
            error: 'Forbidden: You do not have access to this image' 
          });
        }
        
        // Image is part of a public post, allow access
        console.log('✅ Allowing access to image from public art post:', {
          filename,
          artPostId: artPost._id,
        });
      } catch (dbError: any) {
        // If database query fails (e.g., MongoDB not connected), deny access for safety
        console.error('❌ Database error checking art post:', dbError);
        return res.status(403).json({ 
          error: 'Forbidden: You do not have access to this image' 
        });
      }
    }

    const filePath = path.join(UPLOADS_DIR, filename);
    console.log('📂 Looking for file at:', filePath);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      console.error('❌ Image not found locally:', filePath);
      console.error('   Attempting to fetch from Cloudflare R2...');
      
      try {
        const r2Key = `gallery/${filename}`;
        const r2Object = await getR2ObjectStream(r2Key);
        
        res.setHeader('Content-Type', r2Object.contentType || 'image/png');
        if (r2Object.contentLength) {
          res.setHeader('Content-Length', r2Object.contentLength.toString());
        }
        
        r2Object.body.on('error', (streamError) => {
          console.error('❌ Error streaming R2 image:', streamError);
          if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to stream image from R2' });
          }
        });
        
        r2Object.body.pipe(res);
        return;
      } catch (r2Error: any) {
        console.error('❌ Unable to fetch image from R2:', r2Error.message);
        console.error('   This may happen if the image was never uploaded to R2 or has expired');
        return res.status(404).json({ 
          error: 'Image not found',
          message: 'This image may have been lost due to server restart. Please regenerate the image.'
        });
      }
    }

    // Set appropriate content type
    const ext = path.extname(filename).toLowerCase();
    const contentTypes: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
    };

    const contentType = contentTypes[ext] || 'application/octet-stream';
    
    // Set CORS and content headers
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000'); // Cache for 1 year
    res.setHeader('Access-Control-Allow-Origin', '*'); // Allow all origins
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    console.log('✅ Serving image:', {
      filename,
      contentType,
      size: fs.statSync(filePath).size
    });

    // Stream the file
    const fileStream = fs.createReadStream(filePath);
    fileStream.pipe(res);
    return; // Explicit return to satisfy TypeScript
  } catch (error: any) {
    console.error('❌ Error serving image:', error);
    return res.status(500).json({ error: 'Failed to serve image' });
  }
});

/**
 * Serve images stored in Cloudflare R2 via proxy
 * GET /api/gallery/r2?key=<key>
 */
router.get('/r2/:filename?', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const keyParam = req.query.key;
    if (!keyParam || typeof keyParam !== 'string') {
      return res.status(400).json({ error: 'Missing key parameter' });
    }
    
    const decodedKey = decodeURIComponent(keyParam);
    console.log('📥 Streaming R2 image with key:', decodedKey);
    
    const r2Object = await getR2ObjectStream(decodedKey);
    
    res.setHeader('Content-Type', r2Object.contentType || 'image/png');
    if (r2Object.contentLength) {
      res.setHeader('Content-Length', r2Object.contentLength.toString());
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    if (req.params.filename) {
      res.setHeader('Content-Disposition', `inline; filename="${decodeURIComponent(req.params.filename)}"`);
    }
    
    r2Object.body.on('error', (streamError) => {
      console.error('❌ Error streaming R2 image:', streamError);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to stream image from R2' });
      }
    });

    r2Object.body.pipe(res);
    return;
  } catch (error: any) {
    const status = error?.$metadata?.httpStatusCode === 404 ? 404 : 500;
    console.error('❌ Error serving R2 image:', error);
    return res.status(status).json({
      error: status === 404 ? 'Image not found' : 'Failed to fetch image from R2',
    });
  }
});

/**
 * Get all images for a user
 * GET /api/gallery/images
 * Requires Firebase authentication token in Authorization header
 * Returns only images belonging to the authenticated user
 */
router.get('/images', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // Get Firebase UID from verified token
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ 
        error: 'Unauthorized: Invalid authentication token' 
      });
    }

    // Check MongoDB connection
    const mongoose = require('mongoose');
    if (!mongoose.connection || mongoose.connection.readyState !== 1) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const firebaseUid = req.user.uid;
    console.log(`📸 Fetching images for Firebase UID: ${firebaseUid}`);

    // Find user to get MongoDB ObjectId for backward compatibility
    let user = await User.findOne({ firebaseUid });
    if (!user && req.user?.email_verified === true && req.user.email) {
      // Try to find by email and link firebaseUid
      user = await User.findOne({ email: req.user.email, firebaseUid: null });
      if (user && !user.firebaseUid) {
        console.log(`🔄 Linking existing user ${user._id} (email: ${user.email}) to Firebase UID: ${firebaseUid}`);
        user.firebaseUid = firebaseUid;
        await user.save();
      }
    }

    // Query images using both Firebase UID and MongoDB ObjectId for backward compatibility
    // Old images might be stored with MongoDB ObjectId, new ones with Firebase UID
    // Also check if userId matches firebaseUid directly (in case of string comparison issues)
    const userIds = [firebaseUid];
    if (user) {
      const mongoObjectId = user._id.toString();
      userIds.push(mongoObjectId);
    }

    // Remove duplicates
    const uniqueUserIds = [...new Set(userIds)];
    console.log(`🔍 Querying images with userIds:`, uniqueUserIds);

    // Fetch images for this user (try both Firebase UID and MongoDB ObjectId)
    const images = await GeneratedImage.find({ userId: { $in: uniqueUserIds } })
      .sort({ createdAt: -1 })
      .exec();
    
    // Also try a direct query by firebaseUid in case of any string matching issues
    const directImages = await GeneratedImage.find({ userId: firebaseUid })
      .sort({ createdAt: -1 })
      .exec();
    
    // Combine and deduplicate by _id
    const allImagesMap = new Map();
    [...images, ...directImages].forEach(img => {
      if (!allImagesMap.has(img._id.toString())) {
        allImagesMap.set(img._id.toString(), img);
      }
    });
    const allImages = Array.from(allImagesMap.values());
    
    // Update any old images to use Firebase UID instead of MongoDB ObjectId
    if (user && allImages.length > 0) {
      const mongoObjectId = user._id.toString();
      const imagesToUpdate = allImages.filter(img => img.userId === mongoObjectId);
      
      if (imagesToUpdate.length > 0) {
        console.log(`🔄 Found ${imagesToUpdate.length} images with old MongoDB ObjectId, updating to Firebase UID...`);
        await GeneratedImage.updateMany(
          { userId: mongoObjectId },
          { $set: { userId: firebaseUid } }
        );
        console.log(`✅ Updated ${imagesToUpdate.length} images to use Firebase UID`);
        
        // Update the in-memory objects too
        allImages.forEach(img => {
          if (img.userId === mongoObjectId) {
            img.userId = firebaseUid;
          }
        });
      }
    }
    
    console.log(`📸 Found ${allImages.length} images for Firebase UID: ${firebaseUid}${user ? ` (User ID: ${user._id})` : ''}`);

    // Fix image URLs that have old localhost/IP addresses or wrong backend domain to use the current base URL
    const currentBaseUrl = getBaseUrl();
    const imagesWithFixedUrls = allImages.map(image => {
      const imageObj = image.toObject();
      // If URL contains old localhost, local IP, or wrong backend domain, replace it with current base URL
      if (imageObj.imageUrl) {
        // Replace any http://localhost:PORT or http://192.168.x.x:PORT with current base URL
        const oldUrl = imageObj.imageUrl;
        imageObj.imageUrl = oldUrl.replace(/http:\/\/(localhost|192\.168\.\d+\.\d+|127\.0\.0\.1):\d+/, currentBaseUrl);
        if (oldUrl !== imageObj.imageUrl) {
          console.log(`🔄 Fixed image URL for ${image._id}: ${oldUrl.substring(0, 60)}... -> ${imageObj.imageUrl.substring(0, 60)}...`);
        }
      }
      imageObj.imageUrl = normalizeImageUrl(imageObj.imageUrl);
      return imageObj;
    });

    console.log(`📸 Fetched ${allImages.length} images for Firebase UID ${firebaseUid}`);

    return res.json({
      success: true,
      data: imagesWithFixedUrls,
    });
  } catch (error: any) {
    console.error('Error fetching gallery images:', error);
    return res.status(500).json({ 
      error: 'Failed to fetch gallery images',
      details: error.message 
    });
  }
});

/**
 * Get total count of all generated images across the app
 * GET /api/gallery/total-count
 * Public endpoint (no auth required)
 */
router.get('/total-count', async (req: Request, res: Response) => {
  try {
    // Check MongoDB connection
    const mongoose = require('mongoose');
    if (!mongoose.connection || mongoose.connection.readyState !== 1) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const totalCount = await GeneratedImage.countDocuments({});
    
    console.log(`📊 Total generated images count: ${totalCount}`);
    
    return res.json({
      success: true,
      data: {
        totalCreated: totalCount,
      },
    });
  } catch (error: any) {
    console.error('Error getting total count:', error);
    // Return 503 for MongoDB timeout errors
    if (error.message?.includes('buffering timed out') || error.message?.includes('MongoDB')) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: error.message 
      });
    }
    return res.status(500).json({ 
      error: 'Failed to get total count',
      details: error.message 
    });
  }
});

/**
 * Delete an image from gallery
 * DELETE /api/gallery/images/:imageId
 * Requires Firebase authentication token in Authorization header
 * Verifies that the image belongs to the authenticated user
 */
router.delete('/images/:imageId', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { imageId } = req.params;

    // Get Firebase UID from verified token
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ 
        error: 'Unauthorized: Invalid authentication token' 
      });
    }

    const firebaseUid = req.user.uid;

    // Verify the image belongs to the user
    const image = await GeneratedImage.findById(imageId);

    if (!image) {
      return res.status(404).json({ 
        error: 'Image not found' 
      });
    }

    if (image.userId !== firebaseUid) {
      console.error('❌ Unauthorized delete attempt:', {
        imageId,
        imageUserId: image.userId,
        requestFirebaseUid: firebaseUid,
      });
      return res.status(403).json({ 
        error: 'Forbidden: You do not have permission to delete this image' 
      });
    }

    await GeneratedImage.findByIdAndDelete(imageId);

    console.log(`🗑️ Image deleted from gallery: ${imageId}`);

    return res.json({
      success: true,
      message: 'Image deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting image:', error);
    return res.status(500).json({ 
      error: 'Failed to delete image',
      details: error.message 
    });
  }
});

export default router;
