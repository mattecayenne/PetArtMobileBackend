#!/usr/bin/env node

/**
 * Simple script to add a product from catalog to shop
 */

const https = require('https');
require('dotenv').config({ path: '.env' });

const PRINTIFY_API_KEY = process.env.PRINTIFY_API_KEY;
const PRINTIFY_SHOP_ID = process.env.PRINTIFY_SHOP_ID;
const BLUEPRINT_ID = 937;
const TITLE = "Pet Art Canvas - Matte Stretched";

async function makeRequest(options, data = null) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ statusCode: res.statusCode, data: body });
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function main() {
  console.log('🚀 Adding Product 937 to Shop...\n');
  
  // Step 1: Get blueprint and provider
  const blueprintRes = await makeRequest({
    hostname: 'api.printify.com',
    path: '/v1/catalog/blueprints.json',
    method: 'GET',
    headers: { 'Authorization': `Bearer ${PRINTIFY_API_KEY}` }
  });
  
  const blueprint = JSON.parse(JSON.stringify(blueprintRes.data)).find(b => b.id === BLUEPRINT_ID);
  console.log(`✅ Found blueprint: ${blueprint.title}`);
  
  const providersRes = await makeRequest({
    hostname: 'api.printify.com',
    path: `/v1/catalog/blueprints/${BLUEPRINT_ID}/print_providers.json`,
    method: 'GET',
    headers: { 'Authorization': `Bearer ${PRINTIFY_API_KEY}` }
  });
  
  const provider = JSON.parse(JSON.stringify(providersRes.data))[0];
  console.log(`✅ Using provider: ${provider.title} (ID: ${provider.id})`);
  
  // Step 2: Get variants
  const variantsRes = await makeRequest({
    hostname: 'api.printify.com',
    path: `/v1/catalog/blueprints/${BLUEPRINT_ID}/print_providers/${provider.id}/variants.json`,
    method: 'GET',
    headers: { 'Authorization': `Bearer ${PRINTIFY_API_KEY}` }
  });
  
  const variantsData = variantsRes.data.variants || variantsRes.data;
  const variants = Array.isArray(variantsData) ? variantsData.slice(0, 5) : [variantsData];
  console.log(`✅ Found ${variants.length} variants to add`);
  
  // Step 3: Create product
  const createPayload = {
    title: TITLE,
    description: "Custom pet art printed on high-quality matte canvas",
    blueprint_id: BLUEPRINT_ID,
    print_provider_id: provider.id,
    variants: variants.map(v => ({ id: v.id, price: 2999 })), // $29.99 in cents
    print_areas: [{
      variant_ids: variants.map(v => v.id),
      placeholders: blueprint.images.map(img => ({
        position: img.position,
        images: []
      }))
    }]
  };
  
  console.log('\n📤 Creating product in shop...');
  const createRes = await makeRequest({
    hostname: 'api.printify.com',
    path: `/v1/shops/${PRINTIFY_SHOP_ID}/products.json`,
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
      'Content-Type': 'application/json'
    }
  }, createPayload);
  
  console.log(`Status: ${createRes.statusCode}`);
  console.log('Response:', JSON.stringify(createRes.data, null, 2));
  
  if (createRes.statusCode === 200 || createRes.statusCode === 201) {
    const product = createRes.data;
    console.log(`\n✅ Product created! ID: ${product.id}`);
    console.log(`\n📋 Next: Run get-product-variants.js with the new product ID`);
  }
}

main().catch(console.error);

