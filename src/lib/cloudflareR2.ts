import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Readable } from 'stream';

/**
 * Cloudflare R2 Image Storage
 * Easiest and cheapest option for image storage
 * 
 * Setup:
 * 1. Create a Cloudflare account
 * 2. Go to R2 → Create bucket
 * 3. Get API token with read/write permissions
 * 4. Add credentials to .env file
 */

let s3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (!s3Client) {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
    const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME;

    if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
      console.warn('⚠️ Cloudflare R2 credentials not configured. Using mock URLs.');
      console.warn('   Set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY, CLOUDFLARE_R2_BUCKET_NAME');
      return null as any;
    }

    const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
    console.log(`🔗 Connecting to Cloudflare R2 endpoint: ${endpoint}`);

    s3Client = new S3Client({
      region: 'auto',
      endpoint: endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  return s3Client;
}

export interface R2UploadResult {
  publicUrl: string;
  key: string | null;
}

/**
 * Upload image to Cloudflare R2
 */
export async function uploadImageToR2(
  imageBuffer: Buffer | string,
  fileName: string,
  contentType: string = 'image/jpeg',
  customKey?: string
): Promise<R2UploadResult> {
  try {
    const client = getS3Client();
    const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME!;
    
    if (!client) {
      // Return mock URL if not configured
      return {
        publicUrl: `https://storage.petart.app/images/${Date.now()}_${Math.random().toString(36).substr(2, 9)}.jpg`,
        key: null,
      };
    }

    // Generate unique file name
    const key = customKey || (() => {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substr(2, 9);
      return `canvas-art/${timestamp}_${random}_${fileName}`;
    })();

    console.log(`📤 Uploading to R2: ${key}`);

    // Upload file
    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: imageBuffer,
      ContentType: contentType,
      ACL: 'public-read',
    });

    await client.send(command);

    // Return public URL (you need to configure a custom domain or use R2.dev)
    // Option 1: Use R2.dev public URL (requires enabling on bucket)
    const publicUrl = `https://pub-${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.dev/${key}`;
    
    // Option 2: Use custom domain (if configured)
    // const publicUrl = `https://your-domain.com/${key}`;
    
    console.log(`✅ Uploaded to: ${publicUrl}`);
    console.log(`   File key: ${key}`);
    
    return {
      publicUrl,
      key,
    };

  } catch (error) {
    console.error('R2 upload error:', error);
    throw new Error(`Failed to upload image to R2: ${error}`);
  }
}

/**
 * Upload from URL (for existing images)
 */
export async function uploadImageUrlToR2(imageUrl: string): Promise<string> {
  try {
    // Fetch the image
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.statusText}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    const fileName = imageUrl.split('/').pop() || 'image.jpg';

    const result = await uploadImageToR2(buffer, fileName, contentType);
    return result.publicUrl;

  } catch (error) {
    console.error('Image URL upload error:', error);
    throw error;
  }
}

/**
 * Retrieve an image stream from Cloudflare R2
 */
export async function getR2ObjectStream(key: string): Promise<{
  body: Readable;
  contentType?: string;
  contentLength?: number;
}> {
  const client = getS3Client();
  if (!client) {
    throw new Error('Cloudflare R2 client is not configured');
  }

  const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME;
  if (!bucketName) {
    throw new Error('CLOUDFLARE_R2_BUCKET_NAME is not configured');
  }

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: key,
  });

  const response = await client.send(command);
  const body = response.Body as Readable | undefined;
  if (!body) {
    throw new Error('Cloudflare R2 returned an empty body');
  }

  return {
    body,
    contentType: response.ContentType,
    contentLength: response.ContentLength,
  };
}

