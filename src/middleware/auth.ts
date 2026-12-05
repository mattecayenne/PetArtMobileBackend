import { Request, Response, NextFunction } from 'express';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';
import { verifyAdmin } from '../lib/adminAuth';

/**
 * Combined middleware that verifies Firebase token and admin access
 * This is a convenience middleware that chains verifyFirebaseToken and verifyAdmin
 */
export function authenticateAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // First verify Firebase token
  verifyFirebaseToken(req as AuthenticatedRequest, res, () => {
    // Then verify admin access
    verifyAdmin(req as AuthenticatedRequest, res, next);
  });
}

