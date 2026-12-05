#!/usr/bin/env node

/**
 * Add Product to Shop from Printify Catalog
 * 
 * Fetches the product from the catalog (not from your shop) and displays
 * how to add it programmatically.
 * 
 * Usage:
 *   node scripts/add-product-from-catalog.js
 */

const https = require('https');
require('dotenv').config({ path: '.env' });

const PRINTIFY_API_KEY = process.env.PRINTIFY_API_KEY;
const PRINTIFY_SHOP_ID = process.env.PRINTIFY_SHOP_ID;
const BLUEPRINT_ID = 937;

if (!PRINTIFY_API_KEY || !PRINTIFY_SHOP_ID) {
  console.error('❌ Missing Printify credentials in .env file');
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
 * Main execution
 */
async function main() {
  console.log('🔍 Fetching Product from Printify Catalog...');
  console.log(`📦 Blueprint ID: ${BLUEPRINT_ID}`);
  console.log('');
  
  try {
    // Step 1: Get blueprint details
    const blueprintResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/catalog/blueprints.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (blueprintResponse.statusCode !== 200) {
      console.error('❌ Failed to fetch blueprints:', blueprintResponse.data);
      process.exit(1);
    }
    
    const blueprints = Array.isArray(blueprintResponse.data) 
      ? blueprintResponse.data 
      : blueprintResponse.data.data || [];
    
    const blueprint = blueprints.find(b => b.id === BLUEPRINT_ID);
    
    if (!blueprint) {
      console.error(`❌ Blueprint ${BLUEPRINT_ID} not found`);
      process.exit(1);
    }
    
    console.log(`✅ Found: ${blueprint.title}`);
    console.log('');
    
    // Step 2: Get print providers
    const providersResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/catalog/blueprints/${BLUEPRINT_ID}/print_providers.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    
    const providers = Array.isArray(providersResponse.data) 
      ? providersResponse.data 
      : providersResponse.data.data || [];
    
    if (providers.length === 0) {
      console.error('❌ No print providers available');
      process.exit(1);
    }
    
    const provider = providers[0];
    console.log(`✅ Print Provider: ${provider.title} (ID: ${provider.id})`);
    console.log('');
    
    // Step 3: Get variants
    const variantsResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/catalog/blueprints/${BLUEPRINT_ID}/print_providers/${provider.id}/variants.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    
    const variants = Array.isArray(variantsResponse.data) 
      ? variantsResponse.data 
      : (variantsResponse.data.variants || variantsResponse.data.data) || [];
    
    console.log(`✅ Found ${variants.length} variants`);
    console.log('');
    
    // Display variants grouped by orientation
    const horizontal = variants.filter(v => {
      const title = v.title.toLowerCase();
      return title.includes('horizontal') || title.includes('landscape') || title.includes('"x') && title.includes('"') && !title.includes('""x');
    });
    
    const vertical = variants.filter(v => {
      const title = v.title.toLowerCase();
      return title.includes('vertical') || title.includes('portrait');
    });
    
    const square = variants.filter(v => {
      const title = v.title.toLowerCase();
      return title.includes('square') || (title.includes('"x') && title.split('"x')[0] === title.split('"x')[1]);
    });
    
    console.log('📊 Variants by Orientation:');
    console.log(`   Horizontal: ${horizontal.length}`);
    console.log(`   Vertical: ${vertical.length}`);
    console.log(`   Square: ${square.length}`);
    console.log(`   Total: ${variants.length}`);
    console.log('');
    
    // Show sample variants
    console.log('📋 Sample Variants:');
    variants.slice(0, 10).forEach(v => {
      const price = typeof v.price === 'number' ? v.price : (v.price || 0);
      console.log(`   ID: ${v.id} | ${v.title} | $${price.toFixed(2)}`);
    });
    
    console.log('');
    console.log('─'.repeat(80));
    console.log('');
    console.log('✅ All variant IDs (copy these):');
    console.log('');
    
    // Generate SIZE_TO_VARIANT mapping
    const mapping = {};
    
    variants.forEach(variant => {
      // Extract size from variant title
      const sizeMatch = variant.title.match(/(\d+)"x(\d+)"/);
      if (sizeMatch) {
        const size = `${sizeMatch[1]}x${sizeMatch[2]}`;
        mapping[size] = variant.id;
      }
    });
    
    if (Object.keys(mapping).length > 0) {
      console.log('const SIZE_TO_VARIANT: Record<string, number> = {');
      const sortedSizes = Object.keys(mapping).sort((a, b) => {
        const [aW, aH] = a.split('x').map(Number);
        const [bW, bH] = b.split('x').map(Number);
        return aW - bW || aH - bH;
      });
      
      sortedSizes.forEach((size, index) => {
        const comma = index < sortedSizes.length - 1 ? ',' : '';
        console.log(`  '${size}': ${mapping[size]}${comma}`);
      });
      
      console.log('};');
    } else {
      console.log('⚠️  Could not extract sizes. Showing variant IDs manually:');
      variants.forEach(v => {
        console.log(`  Variant ID ${v.id}: ${v.title}`);
      });
    }
    
    console.log('');
    console.log('─'.repeat(80));
    console.log('');
    console.log('💡 To add this product to your shop via API:');
    console.log('');
    console.log(`curl -X POST "https://api.printify.com/v1/shops/${PRINTIFY_SHOP_ID}/products.json" \\`);
    console.log(`  -H "Authorization: Bearer ${PRINTIFY_API_KEY.substring(0, 50)}..." \\`);
    console.log(`  -H "Content-Type: application/json" \\`);
    console.log(`  -d '{`);
    console.log(`    "title": "Matte Canvas - Pet Art",`);
    console.log(`    "description": "Custom pet art printed on high-quality matte canvas",`);
    console.log(`    "blueprint_id": ${BLUEPRINT_ID},`);
    console.log(`    "print_provider_id": ${provider.id},`);
    console.log(`    "variants": [${variants.slice(0, 3).map(v => `{"id": ${v.id}, "price": ${Math.round(v.price * 100)}}`).join(', ')}]`);
    console.log(`  }'`);
    console.log('');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();

