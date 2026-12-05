/**
 * Image Processing Service
 * Crops AI-generated images to perfectly match Printify canvas aspect ratios
 */

import http from 'http';
import https from 'https';
import sharp from 'sharp';
import { getR2ObjectStream } from './cloudflareR2';

interface CropResult {
  buffer: Buffer;
  width: number;
  height: number;
  originalSize: { width: number; height: number };
  croppedSize: { width: number; height: number };
}

async function downloadFromR2(key: string): Promise<Buffer> {
  const { body } = await getR2ObjectStream(key);
  const chunks: Buffer[] = [];

  for await (const chunk of body as any) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    } else if (typeof chunk === 'string') {
      chunks.push(Buffer.from(chunk));
    } else {
      chunks.push(Buffer.from(chunk));
    }
  }

  return Buffer.concat(chunks);
}

/**
 * Download image from URL
 * Handles gallery serve URLs by reading from local file system if possible
 */
async function downloadImage(url: string): Promise<Buffer> {
  // Check if it's a gallery serve URL (our backend)
  // Format: http://.../api/gallery/serve/<filename>
  const galleryServeMatch = url.match(/\/api\/gallery\/serve\/([^?]+)/);
  
  if (galleryServeMatch) {
    const filename = galleryServeMatch[1];
    const fs = await import('fs');
    const path = await import('path');
    
    // Try to read from local uploads directory
    const uploadsDir = path.join(__dirname, '../../uploads');
    const filePath = path.join(uploadsDir, filename);
    
    try {
      if (fs.existsSync(filePath)) {
        console.log(`📁 Reading image from local file system: ${filename}`);
        const imageBuffer = fs.readFileSync(filePath);
        return imageBuffer;
      } else {
        console.warn(`⚠️ Image file not found locally: ${filePath}, attempting Cloudflare R2...`);
        const r2Key = `gallery/${filename}`;
        try {
          const buffer = await downloadFromR2(r2Key);
          console.log('✅ Downloaded image from R2 storage:', r2Key);
          return buffer;
        } catch (r2Error: any) {
          console.warn(`⚠️ Failed to download image from R2 (${r2Key}): ${r2Error.message}, will try direct URL`);
        }
      }
    } catch (error: any) {
      console.warn(`⚠️ Failed to read image from local file system: ${error.message}, will try to download from URL`);
    }
  }

  // Check if it's a proxied R2 URL (e.g., /api/gallery/r2?key=...)
  try {
    const urlObj = new URL(url);
    if (urlObj.pathname.includes('/api/gallery/r2')) {
      let key = urlObj.searchParams.get('key');
      if (!key) {
        const pathMatch = urlObj.pathname.match(/\/api\/gallery\/r2\/([^?]+)/);
        if (pathMatch && pathMatch[1]) {
          const decodedFilename = decodeURIComponent(pathMatch[1]);
          key = decodedFilename.includes('/') ? decodedFilename : `gallery/${decodedFilename}`;
          console.log('🗝️ Derived R2 key from filename:', key);
        }
      }
      if (key) {
        const decodedKey = decodeURIComponent(key);
        console.log('📦 Downloading image from R2 via proxy key:', decodedKey);
        return await downloadFromR2(decodedKey);
      } else {
        console.warn('⚠️ R2 proxy URL detected but no key could be derived:', url);
      }
    } else if (url.includes('.r2.dev/')) {
      const [, afterDomain] = url.split('.r2.dev/'); 
      if (afterDomain) {
        console.log('📦 Downloading image from direct R2 URL path:', afterDomain);
        return await downloadFromR2(afterDomain);
      }
    }
  } catch {
    // Ignore URL parsing errors here
  }
  
  // For external URLs or if local file not found, download via HTTP
  // If URL has a token parameter, include it in the request
  const urlObj = new URL(url);
  const token = urlObj.searchParams.get('token');
  
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    
    const options: any = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: 'GET',
    };
    
    // Include token in Authorization header if present
    if (token) {
      options.headers = {
        'Authorization': `Bearer ${token}`,
      };
    }
    
    const req = protocol.request(options, (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download image: ${response.statusCode} ${response.statusMessage}`));
        return;
      }

      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    });
    
    req.on('error', reject);
    req.end();
  });
}

/**
 * Get target aspect ratio for a canvas size
 */
function getCanvasAspectRatio(canvasSize: string): number {
  const [width, height] = canvasSize.split('x').map(Number);
  return width / height;
}

/**
 * Determine if image needs cropping and calculate crop dimensions
 */
function calculateCropDimensions(
  imageWidth: number,
  imageHeight: number,
  targetRatio: number
): { width: number; height: number; left: number; top: number } | null {
  const currentRatio = imageWidth / imageHeight;
  
  // If ratios match (within 1% tolerance), no cropping needed
  if (Math.abs(currentRatio - targetRatio) < 0.01) {
    return null;
  }

  let cropWidth: number;
  let cropHeight: number;

  if (currentRatio > targetRatio) {
    // Image is wider than target - crop width
    cropHeight = imageHeight;
    cropWidth = Math.round(imageHeight * targetRatio);
  } else {
    // Image is taller than target - crop height
    cropWidth = imageWidth;
    cropHeight = Math.round(imageWidth / targetRatio);
  }

  // Center the crop
  const left = Math.round((imageWidth - cropWidth) / 2);
  const top = Math.round((imageHeight - cropHeight) / 2);

  return { width: cropWidth, height: cropHeight, left, top };
}

/**
 * Crop image to match canvas aspect ratio perfectly
 * 
 * @param imageUrl - URL of the AI-generated image
 * @param canvasSize - Canvas size (e.g., "8x10", "30x24", "14x14")
 * @returns Cropped image buffer and metadata
 */
export async function cropImageForCanvas(
  imageUrl: string,
  canvasSize: string
): Promise<CropResult> {
  console.log(`📐 Processing image for canvas size: ${canvasSize}`);
  
  // Download the image
  console.log('📥 Downloading image from URL...');
  const imageBuffer = await downloadImage(imageUrl);
  
  // Get image metadata
  const image = sharp(imageBuffer);
  const metadata = await image.metadata();
  
  if (!metadata.width || !metadata.height) {
    throw new Error('Failed to read image dimensions');
  }

  console.log(`📏 Original image size: ${metadata.width}x${metadata.height}`);
  
  // Get target aspect ratio from canvas size
  const targetRatio = getCanvasAspectRatio(canvasSize);
  console.log(`🎯 Target aspect ratio: ${targetRatio.toFixed(3)} (${canvasSize})`);
  
  // Calculate crop dimensions
  const cropDimensions = calculateCropDimensions(
    metadata.width,
    metadata.height,
    targetRatio
  );

  if (!cropDimensions) {
    console.log('✅ Image already matches canvas aspect ratio - no cropping needed');
    return {
      buffer: imageBuffer,
      width: metadata.width,
      height: metadata.height,
      originalSize: { width: metadata.width, height: metadata.height },
      croppedSize: { width: metadata.width, height: metadata.height },
    };
  }

  // Perform the crop
  console.log(`✂️  Cropping from center: ${cropDimensions.width}x${cropDimensions.height} (offset: ${cropDimensions.left},${cropDimensions.top})`);
  
  const croppedBuffer = await image
    .extract({
      left: cropDimensions.left,
      top: cropDimensions.top,
      width: cropDimensions.width,
      height: cropDimensions.height,
    })
    .toBuffer();

  console.log(`✅ Image cropped successfully: ${cropDimensions.width}x${cropDimensions.height}`);
  
  return {
    buffer: croppedBuffer,
    width: cropDimensions.width,
    height: cropDimensions.height,
    originalSize: { width: metadata.width, height: metadata.height },
    croppedSize: { width: cropDimensions.width, height: cropDimensions.height },
  };
}

/**
 * Crop AI image to standard canvas aspect ratios
 * 
 * OpenAI generates:
 * - Portrait: 1024x1536 (2:3 ratio = 0.667)
 * - Landscape: 1536x1024 (3:2 ratio = 1.5)
 * - Square: 1024x1024 (1:1 ratio = 1.0)
 * 
 * Printify canvases need:
 * - Portrait: 4:5 ratio (0.8) → Crop 1024x1536 to 1024x1280
 * - Landscape: 5:4 ratio (1.25) → Crop 1536x1024 to 1280x1024
 * - Square: 1:1 ratio (1.0) → No cropping needed
 */
export async function cropAIImageForPrintify(
  imageUrl: string,
  canvasSize: string
): Promise<CropResult> {
  return cropImageForCanvas(imageUrl, canvasSize);
}

