#!/usr/bin/env node

/**
 * Get Product Variants from Printify
 * 
 * Fetches all variants for a published product and displays them
 * in a format that can be easily copied to update the SIZE_TO_VARIANT mapping.
 * 
 * Usage:
 *   node scripts/get-product-variants.js <productId>
 */

const https = require('https');
require('dotenv').config({ path: '.env' });

const PRINTIFY_API_KEY = process.env.PRINTIFY_API_KEY;
const PRINTIFY_SHOP_ID = process.env.PRINTIFY_SHOP_ID;
const PRODUCT_ID = process.argv[2];

if (!PRINTIFY_API_KEY || !PRINTIFY_SHOP_ID) {
  console.error('❌ Missing Printify credentials in .env file');
  process.exit(1);
}

if (!PRODUCT_ID) {
  console.error('❌ Please provide a product ID');
  console.error('Usage: node scripts/get-product-variants.js <productId>');
  process.exit(1);
}

/**
 * Make a request to Printify API
 */
function makeRequest(options) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let body = '';
      
      res.on('data', (chunk) => {
        body += chunk;
      });
      
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({
            statusCode: res.statusCode,
            data: parsed
          });
        } catch (e) {
          resolve({
            statusCode: res.statusCode,
            data: body
          });
        }
      });
    });
    
    req.on('error', reject);
    req.end();
  });
}

/**
 * Convert size string to variant mapping
 */
function sizeToVariantMapping(size, variant) {
  return `'${size}': ${variant.id}`;
}

/**
 * Main execution
 */
async function main() {
  console.log('🔍 Fetching product variants...');
  console.log(`📦 Product ID: ${PRODUCT_ID}`);
  console.log('');
  
  try {
    const options = {
      hostname: 'api.printify.com',
      path: `/v1/shops/${PRINTIFY_SHOP_ID}/products/${PRODUCT_ID}.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'PetArtApp/1.0'
      }
    };
    
    const response = await makeRequest(options);
    
    if (response.statusCode !== 200) {
      console.error('❌ Failed to fetch product:', response.data);
      process.exit(1);
    }
    
    const product = response.data;
    
    console.log(`✅ Found product: ${product.title}`);
    console.log(`📊 Total variants: ${product.variants.length}`);
    console.log('');
    
    // Display all variants
    console.log('📋 Variants List:');
    console.log('─'.repeat(80));
    
    const sizeMapping = {};
    
    product.variants.forEach(variant => {
      const status = variant.is_enabled ? '✅ Enabled' : '❌ Disabled';
      const availability = variant.is_available ? 'Available' : 'Not Available';
      
      // Try to extract size from variant title
      const sizeMatch = variant.title.match(/(\d+)"x(\d+)"/);
      if (sizeMatch) {
        const size = `${sizeMatch[1]}x${sizeMatch[2]}`;
        sizeMapping[size] = variant.id;
      }
      
      console.log(`   ${variant.id}: ${variant.title}`);
      console.log(`      Price: $${variant.price} | SKU: ${variant.sku}`);
      console.log(`      Status: ${status} | ${availability}`);
      console.log('');
    });
    
    console.log('─'.repeat(80));
    console.log('');
    
    // Generate SIZE_TO_VARIANT mapping
    if (Object.keys(sizeMapping).length > 0) {
      console.log('📝 SIZE_TO_VARIANT Mapping (copy this to imageUpload.ts):');
      console.log('');
      console.log('const SIZE_TO_VARIANT: Record<string, number> = {');
      
      // Sort by size dimensions
      const sortedSizes = Object.keys(sizeMapping).sort((a, b) => {
        const [aW, aH] = a.split('x').map(Number);
        const [bW, bH] = b.split('x').map(Number);
        return aW - bW || aH - bH;
      });
      
      sortedSizes.forEach((size, index) => {
        const comma = index < sortedSizes.length - 1 ? ',' : '';
        console.log(`  '${size}': ${sizeMapping[size]}${comma}`);
      });
      
      console.log('};');
      console.log('');
    } else {
      console.log('⚠️  Could not extract sizes from variant titles');
      console.log('   Manual mapping may be required');
      console.log('');
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();

