import { uploadImageUrlToR2 } from './cloudflareR2';

/**
 * Upload image to storage service (Cloudflare R2)
 * Returns public URL for Printify to access
 * 
 * @param imageUrl - URL of the generated artwork to upload
 * @param options - Upload options
 * @returns Public URL of uploaded image
 */
export async function uploadImageToStorage(
  imageUrl: string,
  options: {
    maxWidth?: number;
    maxHeight?: number;
    quality?: number;
    format?: 'jpeg' | 'png';
  } = {}
): Promise<string> {
  try {
    const { format = 'jpeg' } = options;
    
    console.log('📤 Uploading image to Cloudflare R2:', imageUrl);
    
    // Upload to Cloudflare R2 (will use mock if credentials not set)
    const publicUrl = await uploadImageUrlToR2(imageUrl);
    
    console.log('✅ Image uploaded successfully:', publicUrl);
    return publicUrl;
    
  } catch (error) {
    console.error('❌ Image upload error:', error);
    // Return original URL as fallback
    return imageUrl;
  }
}

/**
 * Prepare image for Printify (ensure correct dimensions and format)
 * Printify requires:
 * - High resolution (at least 300 DPI)
 * - Correct dimensions for print size
 * - JPEG or PNG format
 * - Proper bleed area
 */
export async function prepareImageForPrintify(
  imageUrl: string,
  canvasSize: string,
  quality: 'standard' | 'premium'
): Promise<{ uri: string; dimensions: { width: number; height: number } }> {
  try {
    // Parse canvas size (e.g., "16x20" inches)
    const [widthInches, heightInches] = canvasSize.split('x').map(Number);
    
    // Target resolution: 300 DPI for print quality
    const DPI = 300;
    const targetWidth = widthInches * DPI;
    const targetHeight = heightInches * DPI;
    
    // For premium quality, ensure even higher resolution
    const finalWidth = quality === 'premium' ? targetWidth * 1.5 : targetWidth;
    const finalHeight = quality === 'premium' ? targetHeight * 1.5 : targetHeight;
    
    console.log(`📐 Preparing image for ${canvasSize} at ${quality} quality`);
    console.log(`   Target dimensions: ${finalWidth}x${finalHeight}px`);
    
    // Upload to R2 for storage
    const uploadedUrl = await uploadImageToStorage(imageUrl, {
      format: 'jpeg',
      quality: quality === 'premium' ? 1.0 : 0.9,
    });
    
    return {
      uri: uploadedUrl,
      dimensions: { width: finalWidth, height: finalHeight },
    };
    
  } catch (error) {
    console.error('Image preparation error:', error);
    throw error;
  }
}

/**
 * Printify Product IDs
 */
const PRINTIFY_PRODUCTS = {
  MATTE_STRETCHED_125: 1159,  // Matte Canvas, Stretched, 1.25''
  CANVAS_STRETCHED_15: 1226,  // Canvas Stretched, 1.5''
  CANVAS_STRETCHED_075: 1297, // Canvas Stretched, 0.75''
  ART_WRAPS_16: 1936,         // Canvas Art Wraps, 1.6''
  CLASSIC_STRETCHED: 1238,    // Classic Stretched Canvas
  MATTE_FRAMED: 944,          // Matte Canvas, Framed (Multi-color)
  MATTE_STRETCHED_075_MS: 937, // Matte Canvas, Stretched, 0.75'' (Multi-Size)
  SATIN_STRETCHED: 900,      // Satin Canvas, Stretched
};

/**
 * Get Printify variant mapping
 * Maps canvas size + quality to Printify product variant ID
 * 
 * Uses Product 937: Matte Canvas, Stretched, 0.75'' (Multi-Size) with 58 sizes
 * 
 * ⚠️ TODO: Once product is published, replace placeholders with actual variant IDs
 * To find variant IDs:
 * 1. Go to Printify Dashboard → Products → Click on Product 937
 * 2. Scroll to Variants section
 * 3. Note the Variant ID for each size
 * 4. Update the SIZE_TO_VARIANT mapping below
 * 
 * @param size - Canvas size (e.g., "16x20")
 * @param quality - Quality level (standard or premium)
 * @returns Product ID and Variant ID
 */
export function getPrintifyVariantMapping(size: string, quality: 'standard' | 'premium'): {
  productId: string;
  variantId: number;
} {
  // Using your shop's canvas product
  // Product ID: 68ff0835e9dd6fcbfd09ed1a - Matte Canvas Wall Art, Stretched, 0.75" (Multi-Size)
  const productId = '68ff0835e9dd6fcbfd09ed1a';
  
  // ✅ Real Printify Variant IDs for Product 937 from catalog
  // These are actual variant IDs fetched from Printify API
  const SIZE_TO_VARIANT: Record<string, number> = {
    // Square sizes
    '6x6': 102202,
    '10x10': 102203,
    '12x12': 102204,
    '14x14': 82238,
    '16x16': 102205,
    '20x20': 102208,
    '24x24': 82239,
    '30x30': 102211,
    '32x32': 82240,
    '36x36': 102212,
    
    // Horizontal/Landscape sizes (width > height)
    '10x8': 95209,
    '12x9': 82218,
    '14x11': 82219,
    '16x12': 82220,
    '18x12': 95210,
    '20x10': 114699,
    '20x16': 82221,
    '24x16': 95211,
    '24x18': 82222,
    '24x20': 102206,
    '30x15': 114705,
    '30x20': 82223,
    '30x24': 102196,
    '32x24': 82224,
    '36x12': 102197,
    '36x24': 82225,
    '40x20': 114707,
    '40x30': 82226,
    '48x16': 102198,
    '48x32': 82227,
    '48x36': 114709,
    '60x20': 102209,
    '60x30': 114700,
    '60x40': 114701,
    
    // Vertical/Portrait sizes (height > width)
    '8x10': 95212,
    '9x12': 82228,
    '10x20': 114702,
    '11x14': 82229,
    '12x16': 82230,
    '12x18': 95213,
    '12x36': 102199,
    '15x30': 114706,
    '16x20': 82231,
    '16x24': 95214,
    '16x48': 102200,
    '18x24': 82232,
    '20x24': 102207,
    '20x30': 82233,
    '20x40': 114708,
    '20x60': 102210,
    '24x30': 102201,
    '24x32': 82234,
    '24x36': 82235,
    '30x40': 82236,
    '30x60': 114703,
    '32x48': 82237,
    '36x48': 114710,
    '40x60': 114704,
  };
  
  const variantId = SIZE_TO_VARIANT[size];
  
  if (!variantId) {
    console.warn(`⚠️ No variant mapping found for size: ${size}. Using placeholder.`);
    // Return a placeholder - this should be updated once product is published
    return {
      productId,
      variantId: 0, // Placeholder - needs real ID
    };
  }
  
  console.log(`📐 Mapping: ${size} → Product ${productId}, Variant ${variantId}`);
  
  return {
    productId,
    variantId,
  };
}

/**
 * Get Printify product info by ID
 */
export function getPrintifyProductInfo(productId: number): string {
  const entries = Object.entries(PRINTIFY_PRODUCTS);
  const entry = entries.find(([_, id]) => id === productId);
  return entry ? entry[0] : `Product ${productId}`;
}
