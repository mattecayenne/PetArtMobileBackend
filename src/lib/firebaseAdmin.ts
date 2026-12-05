import * as admin from 'firebase-admin';
import { Request, Response, NextFunction } from 'express';

// Initialize Firebase Admin SDK
if (!admin.apps.length) {
  try {
    // Try to initialize with service account credentials from environment
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log('✅ Firebase Admin initialized with service account');
    } else if (process.env.FIREBASE_PROJECT_ID) {
      // Initialize with project ID (for development/testing)
      // This will use Application Default Credentials (ADC)
      admin.initializeApp({
        projectId: process.env.FIREBASE_PROJECT_ID,
      });
      console.log('✅ Firebase Admin initialized with project ID');
    } else {
      console.warn('⚠️ Firebase Admin not initialized: Missing FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_PROJECT_ID');
    }
  } catch (error: any) {
    console.error('❌ Failed to initialize Firebase Admin:', error.message);
  }
}

export const auth = admin.auth();

/**
 * Middleware to verify Firebase ID token
 * Adds the decoded token (with uid) to req.user
 * Accepts a Firebase bearer token from the Authorization header.
 */
export interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
    [key: string]: any;
  };
}

export async function verifyFirebaseToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authorization = req.get('authorization');
    const idToken = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];

    if (!idToken) {
      res.status(401).json({ 
        error: 'Unauthorized: Missing or invalid authorization',
        message: 'Please provide a valid Firebase ID token in the Authorization header'
      });
      return;
    }

    // Verify the token
    const decodedToken = await auth.verifyIdToken(idToken);
    
    // Add user info to request object
    req.user = {
      ...decodedToken,
      uid: decodedToken.uid,
      email: decodedToken.email,
    };

    next();
  } catch (error: any) {
    console.error('Firebase token verification failed:', error.code || 'invalid token');
    
    if (error.code === 'auth/id-token-expired') {
      res.status(401).json({ 
        error: 'Unauthorized: Token expired',
        message: 'Please refresh your authentication token'
      });
      return;
    }
    
    if (error.code === 'auth/id-token-revoked') {
      res.status(401).json({ 
        error: 'Unauthorized: Token revoked',
        message: 'Please sign in again'
      });
      return;
    }

    res.status(401).json({ 
      error: 'Unauthorized: Invalid token',
      message: 'Failed to verify authentication token'
    });
  }
}

/**
 * Optional middleware - allows requests without auth but adds user if token is provided
 */
export async function optionalFirebaseToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.split('Bearer ')[1];
      if (idToken) {
        try {
          const decodedToken = await auth.verifyIdToken(idToken);
          req.user = {
            ...decodedToken,
            uid: decodedToken.uid,
            email: decodedToken.email,
          };
          console.log(`✅ Optional token verified for user: ${decodedToken.uid}`);
        } catch (error) {
          // Ignore token errors for optional auth
          console.log('⚠️ Optional token verification failed, continuing without auth');
        }
      }
    }
    
    next();
  } catch (error) {
    // Continue without auth
    next();
  }
}

