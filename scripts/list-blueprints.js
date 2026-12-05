#!/usr/bin/env node

/**
 * List Available Printify Blueprints
 * 
 * Shows all available blueprints (products) in the Printify catalog
 * that you can add to your shop via API.
 * 
 * Usage:
 *   node scripts/list-blueprints.js
 */

const https = require('https');
require('dotenv').config({ path: '.env' });

const PRINTIFY_API_KEY = process.env.PRINTIFY_API_KEY;

if (!PRINTIFY_API_KEY) {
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
  console.log('🔍 Fetching Printify Catalog...');
  console.log('');
  
  try {
    const options = {
      hostname: 'api.printify.com',
      path: '/v1/catalog/blueprints.json',
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PRINTIFY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    };
    
    const response = await makeRequest(options);
    
    if (response.statusCode !== 200) {
      console.error('❌ Failed to fetch blueprints:', response.data);
      process.exit(1);
    }
    
    const blueprints = Array.isArray(response.data) 
      ? response.data 
      : response.data.data || [];
    
    if (blueprints.length === 0) {
      console.log('No blueprints available.');
      return;
    }
    
    console.log(`✅ Found ${blueprints.length} available blueprints`);
    console.log('');
    
    // Filter for canvas-related products
    const canvasProducts = blueprints.filter(b => 
      b.title.toLowerCase().includes('canvas') ||
      b.brand.toLowerCase().includes('canvas')
    );
    
    console.log('🎨 Canvas Products Available:');
    console.log('─'.repeat(80));
    
    canvasProducts.forEach(bp => {
      console.log(`ID: ${bp.id} | ${bp.title}`);
      console.log(`   Brand: ${bp.brand} | Model: ${bp.model}`);
      console.log('');
    });
    
    console.log('─'.repeat(80));
    console.log('');
    
    if (canvasProducts.length === 0) {
      console.log('💡 All Products (first 20):');
      console.log('─'.repeat(80));
      
      blueprints.slice(0, 20).forEach(bp => {
        console.log(`ID: ${bp.id} | ${bp.title}`);
      });
    }
    
    console.log('');
    console.log('💡 To add a product to your shop:');
    console.log('   node scripts/create-and-publish-product.js <blueprintId> "<title>"');
    console.log('');
    console.log('Example:');
    console.log('   node scripts/create-and-publish-product.js 937 "Canvas Canvas"');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();

