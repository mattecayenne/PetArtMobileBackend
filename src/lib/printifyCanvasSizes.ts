/**
 * Canvas size mapping for Printify
 * Blueprint: 1159 - Matte Canvas, Stretched, 1.25"
 * Print Provider: 105 - Jondo
 * 
 * Generated from Printify API on 2025-10-28
 */

export interface CanvasVariant {
  size: string;
  variantId: number;
  orientation: 'horizontal' | 'vertical' | 'square';
  width: number;
  height: number;
}

export const CANVAS_VARIANTS: Record<string, CanvasVariant> = {
  // VERTICAL/PORTRAIT CANVASES (height > width)
  // Primary sizes shown in frontend (4:5 ratio for AI images)
  '8x10': { size: '8x10', variantId: 101413, orientation: 'vertical', width: 8, height: 10 },
  '16x20': { size: '16x20', variantId: 91646, orientation: 'vertical', width: 16, height: 20 },
  '24x30': { size: '24x30', variantId: 101411, orientation: 'vertical', width: 24, height: 30 },
  
  // Additional sizes available from Printify (not shown in frontend)
  '9x12': { size: '9x12', variantId: 91640, orientation: 'vertical', width: 9, height: 12 },
  '10x20': { size: '10x20', variantId: 91642, orientation: 'vertical', width: 10, height: 20 },
  '12x36': { size: '12x36', variantId: 91645, orientation: 'vertical', width: 12, height: 36 },
  '15x30': { size: '15x30', variantId: 112824, orientation: 'vertical', width: 15, height: 30 },
  '16x48': { size: '16x48', variantId: 101415, orientation: 'vertical', width: 16, height: 48 },
  '20x24': { size: '20x24', variantId: 91649, orientation: 'vertical', width: 20, height: 24 },
  '20x40': { size: '20x40', variantId: 112825, orientation: 'vertical', width: 20, height: 40 },
  '20x60': { size: '20x60', variantId: 91651, orientation: 'vertical', width: 20, height: 60 },
  '24x32': { size: '24x32', variantId: 91652, orientation: 'vertical', width: 24, height: 32 },
  '24x36': { size: '24x36', variantId: 91653, orientation: 'vertical', width: 24, height: 36 },
  '30x40': { size: '30x40', variantId: 91654, orientation: 'vertical', width: 30, height: 40 },
  '30x60': { size: '30x60', variantId: 112138, orientation: 'vertical', width: 30, height: 60 },
  '36x48': { size: '36x48', variantId: 112826, orientation: 'vertical', width: 36, height: 48 },
  '40x60': { size: '40x60', variantId: 112955, orientation: 'vertical', width: 40, height: 60 },

  // HORIZONTAL/LANDSCAPE CANVASES (width > height)
  // Primary sizes shown in frontend (5:4 ratio for AI images)
  '10x8': { size: '10x8', variantId: 101412, orientation: 'horizontal', width: 10, height: 8 },
  '30x24': { size: '30x24', variantId: 101410, orientation: 'horizontal', width: 30, height: 24 },
  
  // Additional sizes available from Printify (not shown in frontend)
  '12x9': { size: '12x9', variantId: 91624, orientation: 'horizontal', width: 12, height: 9 },
  '20x10': { size: '20x10', variantId: 91628, orientation: 'horizontal', width: 20, height: 10 },
  '24x20': { size: '24x20', variantId: 91632, orientation: 'horizontal', width: 24, height: 20 },
  '30x15': { size: '30x15', variantId: 112821, orientation: 'horizontal', width: 30, height: 15 },
  '32x24': { size: '32x24', variantId: 91634, orientation: 'horizontal', width: 32, height: 24 },
  '36x12': { size: '36x12', variantId: 91636, orientation: 'horizontal', width: 36, height: 12 },
  '40x20': { size: '40x20', variantId: 112822, orientation: 'horizontal', width: 40, height: 20 },
  '40x30': { size: '40x30', variantId: 91637, orientation: 'horizontal', width: 40, height: 30 },
  '48x16': { size: '48x16', variantId: 101414, orientation: 'horizontal', width: 48, height: 16 },
  '48x36': { size: '48x36', variantId: 112823, orientation: 'horizontal', width: 48, height: 36 },
  '60x20': { size: '60x20', variantId: 91639, orientation: 'horizontal', width: 60, height: 20 },
  '60x30': { size: '60x30', variantId: 112137, orientation: 'horizontal', width: 60, height: 30 },
  '60x40': { size: '60x40', variantId: 112954, orientation: 'horizontal', width: 60, height: 40 },

  // SQUARE CANVASES (width === height)
  // NOTE: Printify Blueprint 1159 only offers these 4 square sizes
  '6x6': { size: '6x6', variantId: 101418, orientation: 'square', width: 6, height: 6 },
  '14x14': { size: '14x14', variantId: 91658, orientation: 'square', width: 14, height: 14 },
  '32x32': { size: '32x32', variantId: 91663, orientation: 'square', width: 32, height: 32 },
  '36x36': { size: '36x36', variantId: 101419, orientation: 'square', width: 36, height: 36 },
};

/**
 * Get canvas variant by size string (e.g., "12x16", "16x12")
 */
export function getCanvasVariant(size: string): CanvasVariant | null {
  // Clean the size string (remove quotes, spaces, inches marks)
  const cleanSize = size
    .replace(/['"]/g, '')
    .replace(/\s+/g, '')
    .replace(/"/g, '')
    .replace(/×/g, 'x')
    .toLowerCase();
  
  return CANVAS_VARIANTS[cleanSize] || null;
}

/**
 * Get default canvas size for a given orientation
 */
export function getDefaultCanvasSize(orientation: 'horizontal' | 'vertical' | 'square'): CanvasVariant {
  switch (orientation) {
    case 'square':
      return CANVAS_VARIANTS['14x14'];
    case 'horizontal':
      return CANVAS_VARIANTS['16x12'];
    case 'vertical':
      return CANVAS_VARIANTS['12x16'];
    default:
      return CANVAS_VARIANTS['12x16'];
  }
}

/**
 * Get all available sizes for a specific orientation
 */
export function getCanvasSizesByOrientation(orientation: 'horizontal' | 'vertical' | 'square'): CanvasVariant[] {
  return Object.values(CANVAS_VARIANTS).filter(variant => variant.orientation === orientation);
}

/**
 * Printify Configuration Constants
 */
export const PRINTIFY_CONFIG = {
  BLUEPRINT_ID: 1159,  // Matte Canvas, Stretched, 1.25"
  PRINT_PROVIDER_ID: 105,  // Jondo
  PRODUCT_TITLE: 'Matte Canvas, Stretched, 1.25"',
  PROVIDER_NAME: 'Jondo'
} as const;
