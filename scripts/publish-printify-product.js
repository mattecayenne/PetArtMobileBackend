#!/usr/bin/env node

/**
 * Publish Printify Product via API
 * 
 * This script publishes a product to your Printify shop via the API
 * since manual publishing doesn't work for API-connected products.
 * 
 * Usage:
 *   node scripts/publish-printify-product.js <productId>
 * 
 * Example:
 *   node scripts/publish-printify-product.js 937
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
  console.error('Usage: node scripts/publish-printify-product.js <productId>');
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
  console.log('🚀 Publishing Printify Product...');
  console.log(`📦 Product ID: ${PRODUCT_ID}`);
  console.log(`🏪 Shop ID: ${PRINTIFY_SHOP_ID}`);
  console.log('');
  
  try {
    // Step 1: Get product details
    console.log('📥 Fetching product details...');
    const getProductOptions = {
      hostname: 'api.printify.com',
      path: `/v1/shops/${PRINTIFY_SHOP_ID}/products/${PRODUCT_ID}.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'PetArtApp/1.0'
      }
    };
    
    const productResponse = await makeRequest(getProductOptions);
    
    if (productResponse.statusCode !== 200) {
      console.error('❌ Failed to fetch product:', productResponse.data);
      process.exit(1);
    }
    
    const product = productResponse.data;
    console.log('✅ Product found:', product.title);
    console.log(`   Published: ${product.is_locked ? 'No' : 'Yes'}`);
    console.log(`   Publishable: ${product.publishable || false}`);
    console.log('');
    
    // Step 2: Publish the product
    if (product.is_locked) {
      console.log('🔓 Product is locked, attempting to publish...');
      
      const publishOptions = {
        hostname: 'api.printify.com',
        path: `/v1/shops/${PRINTIFY_SHOP_ID}/products/${PRODUCT_ID}/publish.json`,
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
          'Content-Type': 'application/json',
          'User-Agent': 'PetArtApp/1.0'
        }
      };
      
      const publishResponse = await makeRequest(publishOptions, {
        title: product.title,
        description: product.description,
        tags: product.tags,
        variants: product.variants.map(v => ({
          id: v.id,
          price: v.price,
          is_enabled: true
        }))
      });
      
      if (publishResponse.statusCode === 200 || publishResponse.statusCode === 201) {
        console.log('✅ Product published successfully!');
        console.log('');
        console.log('📊 Next steps:');
        console.log('1. Wait 5-10 minutes for Printify to process');
        console.log('2. Run: node scripts/get-product-variants.js <productId>');
        console.log('3. Update SIZE_TO_VARIANT mapping in backend/src/lib/imageUpload.ts');
      } else {
        console.error('❌ Failed to publish product:', publishResponse.data);
        process.exit(1);
      }
    } else {
      console.log('ℹ️  Product is already published or being processed');
    }
    
    // Step 3: Try to get the published product variants
    console.log('');
    console.log('📋 Fetching product variants...');
    
    const variantsResponse = await makeRequest({
      hostname: 'api.printify.com',
      path: `/v1/shops/${PRINTIFY_SHOP_ID}/products/${PRODUCT_ID}.json`,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'PetArtApp/1.0'
      }
    });
    
    if (variantsResponse.statusCode === 200) {
      const publishedProduct = variantsResponse.data;
      console.log(`✅ Found ${publishedProduct.variants.length} variants`);
      console.log('');
      
      // Display variants
      publishedProduct.variants.forEach(variant => {
        const isEnabled = variant.is_enabled ? '✅' : '❌';
        console.log(`   ${isEnabled} Variant ${variant.id}: $${variant.price} - ${variant.title}`);
      });
      
      console.log('');
      console.log('💡 Copy these variant IDs and update backend/src/lib/imageUpload.ts');
    } else {
      console.log('⚠️  Could not fetch variants yet. Product may still be processing.');
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();

