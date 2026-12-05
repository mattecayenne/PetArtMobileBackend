#!/usr/bin/env node

/**
 * Create and Publish Printify Product via API
 * 
 * This script:
 * 1. Fetches the product details (blueprint)
 * 2. Adds it to your shop via API
 * 3. Publishes it via API
 * 
 * Usage:
 *   node scripts/create-and-publish-product.js <blueprintId> <title>
 * 
 * Example:
 *   node scripts/create-and-publish-product.js 937 "Matte Canvas, Stretched, 0.75'' Multi-Size"
 */

const https = require('https');
require('dotenv').config({ path: '.env' });

const PRINTIFY_API_KEY = process.env.PRINTIFY_API_KEY;
const PRINTIFY_SHOP_ID = process.env.PRINTIFY_SHOP_ID;
const BLUEPRINT_ID = process.argv[2];
const TITLE = process.argv[3] || 'Custom Canvas Product';

if (!PRINTIFY_API_KEY || !PRINTIFY_SHOP_ID) {
  console.error('❌ Missing Printify credentials in .env file');
  process.exit(1);
}

if (!BLUEPRINT_ID) {
  console.error('❌ Please provide a blueprint/product ID');
  console.error('Usage: node scripts/create-and-publish-product.js <blueprintId> <title>');
  process.exit(1);
}

/**
 * Make a request to Printify API
 */
function makeRequest(options, data = null) {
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
            headers: res.headers,
            data: parsed
          });
        } catch (e) {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            data: body
          });
        }
      });
    });
    
    req.on('error', (error) => {
      reject(error);
    });
    
    if (data) {
      req.write(JSON.stringify(data));
    }
    
    req.end();
  });
}

/**
 * Main execution
 */
async function main() {
  console.log('🚀 Creating and Publishing Printify Product via API...');
  console.log(`📦 Blueprint ID: ${BLUEPRINT_ID}`);
  console.log(`📝 Title: ${TITLE}`);
  console.log(`🏪 Shop ID: ${PRINTIFY_SHOP_ID}`);
  console.log('');
  
  try {
    // Step 1: Get blueprint details
    console.log('📥 Step 1: Fetching blueprint details...');
    const blueprintResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/catalog/blueprints.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'PetArtApp/1.0'
      }
    });
    
    if (blueprintResponse.statusCode !== 200) {
      console.error('❌ Failed to fetch blueprints:', blueprintResponse.data);
      console.log('');
      console.log('💡 Tip: Product might already exist. Try listing your shop products:');
      console.log(`   curl -X GET "https://api.printify.com/v1/shops/${PRINTIFY_SHOP_ID}/products.json" \\`);
      console.log(`   -H "Authorization: Bearer YOUR_TOKEN"`);
      process.exit(1);
    }
    
    const blueprints = Array.isArray(blueprintResponse.data) 
      ? blueprintResponse.data 
      : blueprintResponse.data.data || [];
    
    const blueprint = blueprints.find(b => b.id === parseInt(BLUEPRINT_ID));
    
    if (!blueprint) {
      console.error(`❌ Blueprint ${BLUEPRINT_ID} not found in catalog`);
      console.log('');
      console.log('Available blueprints:');
      blueprints.slice(0, 10).forEach(b => {
        console.log(`   - ${b.id}: ${b.title}`);
      });
      process.exit(1);
    }
    
    console.log(`✅ Found blueprint: ${blueprint.title}`);
    console.log('');
    
    // Step 2: Get print providers for this blueprint
    console.log('📥 Step 2: Fetching print providers...');
    const providersResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/catalog/blueprints/${BLUEPRINT_ID}/print_providers.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (providersResponse.statusCode !== 200) {
      console.error('❌ Failed to fetch print providers:', providersResponse.data);
      process.exit(1);
    }
    
    const providers = Array.isArray(providersResponse.data) 
      ? providersResponse.data 
      : providersResponse.data.data || [];
    
    if (providers.length === 0) {
      console.error('❌ No print providers available for this blueprint');
      process.exit(1);
    }
    
    const printProvider = providers[0]; // Use first available provider
    console.log(`✅ Using print provider: ${printProvider.title}`);
    console.log('');
    
    // Step 3: Get variants for the blueprint and print provider
    console.log('📥 Step 3: Fetching variants...');
    const variantsResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/catalog/blueprints/${BLUEPRINT_ID}/print_providers/${printProvider.id}/variants.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (variantsResponse.statusCode !== 200) {
      console.error('❌ Failed to fetch variants:', variantsResponse.data);
      process.exit(1);
    }
    
    const variants = Array.isArray(variantsResponse.data) 
      ? variantsResponse.data 
      : variantsResponse.data.variants || [];
    
    if (variants.length === 0) {
      console.error('❌ No variants available for this product');
      process.exit(1);
    }
    
    console.log(`✅ Found ${variants.length} variants`);
    console.log('');
    
    // Step 4: Create product in shop
    console.log('📥 Step 4: Creating product in shop...');
    const createPayload = {
      title: TITLE,
      description: blueprint.description || `Custom canvas product: ${TITLE}`,
      blueprint_id: parseInt(BLUEPRINT_ID),
      print_provider_id: printProvider.id,
      variants: variants.map(v => ({
        id: v.id,
        price: Math.round(v.price * 100), // Convert to cents
        is_enabled: true
      })),
      print_areas: [{
        variant_ids: variants.map(v => v.id),
        placeholders: blueprint.images.map((img, i) => ({
          position: img.position,
          images: []
        }))
      }]
    };
    
    const createResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/shops/${PRINTIFY_SHOP_ID}/products.json`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    }, createPayload);
    
    if (createResponse.statusCode === 200 || createResponse.statusCode === 201) {
      const createdProduct = createResponse.data;
      console.log(`✅ Product created! ID: ${createdProduct.id}`);
      console.log('');
      
      // Step 5: Publish the product
      console.log('📥 Step 5: Publishing product...');
      const publishPayload = {
        title: true,
        description: true,
        images: true,
        variants: true,
        tags: true
      };
      
      const publishResponse = await makeRequest({
        hostname: 'api.printify.com',
        path: `/v1/shops/${PRINTIFY_SHOP_ID}/products/${createdProduct.id}/publish.json`,
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
          'Content-Type': 'application/json'
        }
      }, publishPayload);
      
      if (publishResponse.statusCode === 200 || publishResponse.statusCode === 201) {
        console.log(`✅ Product published successfully!`);
        console.log('');
        console.log('📊 Next steps:');
        console.log(`1. Run: node scripts/get-product-variants.js ${createdProduct.id}`);
        console.log('2. Copy the variant IDs');
        console.log('3. Update SIZE_TO_VARIANT mapping in backend/src/lib/imageUpload.ts');
      } else {
        console.error('❌ Failed to publish product:', publishResponse.data);
        console.log('');
        console.log('ℹ️  Product was created but not published. Try publishing manually:');
        console.log(`   curl -X POST "https://api.printify.com/v1/shops/${PRINTIFY_SHOP_ID}/products/${createdProduct.id}/publish.json" \\`);
        console.log(`   -H "Authorization: Bearer ${PRINTIFY_API_KEY}" \\`);
        console.log(`   -H "Content-Type: application/json" \\`);
        console.log(`   -d '{"title": true, "description": true, "variants": true}'`);
      }
    } else {
      // Product might already exist, try to get it
      console.log('⚠️  Could not create product. It might already exist in your shop.');
      console.log('');
      console.log('📊 Listing existing products...');
      
      const listResponse = await makeRequest({
        hostname: 'api.printify.com',
        path: `/v1/shops/${PRINTIFY_SHOP_ID}/products.json?limit=100`,
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (listResponse.statusCode === 200) {
        const products = Array.isArray(listResponse.data) 
          ? listResponse.data 
          : listResponse.data.data || [];
        
        if (products.length > 0) {
          console.log(`Found ${products.length} products in your shop:`);
          products.forEach(p => {
            console.log(`   - ${p.id}: ${p.title}`);
          });
        } else {
          console.log('No products in your shop yet.');
        }
      }
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();

