/**
 * Script to fix image URLs in the database
 * Replaces an operator-supplied old IP with a new IP.
 */

import dotenv from 'dotenv';
import path from 'path';
import { isIP } from 'net';

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { connectToMongoDB } from '../src/lib/mongodb';
import { GeneratedImage } from '../src/models';

async function fixImageUrls() {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await connectToMongoDB();
    console.log('✅ Connected to MongoDB');

    // Find all images with old IP
    const oldIp = process.env.OLD_IMAGE_HOST;
    const newIp = process.env.NEW_IMAGE_HOST;
    if (!oldIp || !newIp || !isIP(oldIp) || !isIP(newIp)) {
      throw new Error('Set OLD_IMAGE_HOST and NEW_IMAGE_HOST to IP addresses');
    }
    
    const images = await GeneratedImage.find({
      imageUrl: { $regex: oldIp.split('.').join('\\.') }
    });

    console.log(`📸 Found ${images.length} images with old IP (${oldIp})`);

    if (images.length === 0) {
      console.log('✅ No images to fix');
      process.exit(0);
    }

    let updated = 0;
    for (const image of images) {
      const oldUrl = image.imageUrl;
      const newUrl = oldUrl.replace(oldIp, newIp);
      
      image.imageUrl = newUrl;
      await image.save();
      updated++;
      
      console.log(`✅ Updated image ${image._id}: ${oldUrl.substring(0, 60)}... -> ${newUrl.substring(0, 60)}...`);
    }

    console.log(`\n✅ Successfully updated ${updated} image URLs`);
    console.log(`   Old IP: ${oldIp}`);
    console.log(`   New IP: ${newIp}`);
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error fixing image URLs:', error);
    process.exit(1);
  }
}

fixImageUrls();

