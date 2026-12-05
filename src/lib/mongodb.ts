import mongoose from 'mongoose';

// MongoDB connection string - default to provided connection string
// Handle quoted values from .env file
const getMongoUri = (): string => {
  const envUri = process.env.DATABASE_URL;
  if (envUri) {
    // Remove quotes if present
    const cleanUri = envUri.replace(/^["']|["']$/g, '');
    // Check if it's a valid MongoDB URI
    if (cleanUri.startsWith('mongodb://') || cleanUri.startsWith('mongodb+srv://')) {
      return cleanUri;
    }
  }
  
  // In production, DATABASE_URL must be set
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL environment variable is required in production');
  }
  
  // Fallback for development only (should not be used in production)
  console.warn('⚠️ DATABASE_URL not set, using development fallback');
  return 'mongodb://localhost:27017/petart';
};

const MONGODB_URI = getMongoUri();

let cachedConnection: typeof mongoose | null = null;

/**
 * Connect to MongoDB
 */
export async function connectToMongoDB(): Promise<typeof mongoose> {
  if (cachedConnection && mongoose.connection.readyState === 1) {
    return cachedConnection;
  }

  try {
    // Close existing connection if it exists but is not ready
    if (cachedConnection && mongoose.connection.readyState !== 1) {
      await mongoose.disconnect();
      cachedConnection = null;
    }

    const connection = await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 10000, // Timeout after 10 seconds
      socketTimeoutMS: 45000, // Close sockets after 45 seconds of inactivity
    });
    
    cachedConnection = connection;
    console.log('✅ MongoDB connected successfully');
    console.log(`   Database: ${mongoose.connection.db?.databaseName}`);
    return connection;
  } catch (error: any) {
    console.error('❌ MongoDB connection error:', error.message || error);
    
    // Provide helpful error messages for common issues
    if (error.message?.includes('IP') || error.message?.includes('whitelist')) {
      console.error('');
      console.error('🔧 FIX: IP Whitelist Issue');
      console.error('   Your MongoDB Atlas cluster is blocking connections from your current IP.');
      console.error('   To fix this:');
      console.error('   1. Go to MongoDB Atlas → Network Access');
      console.error('   2. Click "Add IP Address"');
      console.error('   3. Add "0.0.0.0/0" to allow all IPs (for Render.com)');
      console.error('      OR add Render.com IP ranges (check Render.com docs for IP ranges)');
      console.error('   4. Wait a few minutes for changes to take effect');
      console.error('');
    } else if (error.message?.includes('authentication') || error.message?.includes('credentials')) {
      console.error('');
      console.error('🔧 FIX: Authentication Issue');
      console.error('   Your MongoDB connection string credentials are incorrect.');
      console.error('   Check your DATABASE_URL environment variable in Render.com.');
      console.error('   Set DATABASE_URL using your database provider connection settings.');
      console.error('');
    } else if (error.message?.includes('ENOTFOUND') || error.message?.includes('DNS')) {
      console.error('');
      console.error('🔧 FIX: DNS/Network Issue');
      console.error('   Cannot resolve MongoDB hostname. Check your connection string.');
      console.error('   Make sure your DATABASE_URL is correct in Render.com environment variables.');
      console.error('');
    }
    
    throw error;
  }
}

/**
 * Disconnect from MongoDB
 */
export async function disconnectFromMongoDB(): Promise<void> {
  if (cachedConnection) {
    await mongoose.disconnect();
    cachedConnection = null;
    console.log('✅ MongoDB disconnected');
  }
}

export default connectToMongoDB;

