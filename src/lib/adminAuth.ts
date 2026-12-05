import { User } from '../models';

// List of admin Firebase UIDs (should be moved to environment variables in production)
const ADMIN_UIDS = process.env.ADMIN_UIDS ? process.env.ADMIN_UIDS.split(',').map(uid => uid.trim()).filter(Boolean) : [];

/**
 * Check if a user is an admin
 * @param firebaseUid - Firebase UID of the user
 * @returns True if user is an admin
 */
export async function isAdmin(firebaseUid: string): Promise<boolean> {
  // First, check against hardcoded admin UIDs from environment variable
  if (ADMIN_UIDS.length > 0 && ADMIN_UIDS.includes(firebaseUid)) {
    return true;
  }

  // Then, check user document for admin flag in MongoDB
  try {
    const user = await User.findOne({ firebaseUid });
    if (user && user.isAdmin) {
      return true;
    }
  } catch (error) {
    console.error('Error checking admin status in database:', error);
    // If database check fails, fall back to environment variable only
  }

  return false;
}

/**
 * Middleware to verify admin access
 * Must be used after verifyFirebaseToken
 */
import { Request, Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './firebaseAdmin';

export async function verifyAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user || !req.user.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const isAdminUser = await isAdmin(req.user.uid);
    if (!isAdminUser) {
      res.status(403).json({ error: 'Forbidden: Admin access required' });
      return;
    }

    next();
  } catch (error: any) {
    console.error('Error verifying admin:', error);
    res.status(500).json({ error: 'Failed to verify admin access' });
  }
}


