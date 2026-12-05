import express, { Request, Response } from 'express';
import { Notification } from '../models';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';

const router = express.Router();

/**
 * Get all notifications for the current user
 * GET /api/notifications
 */
router.get('/', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;

    const notifications = await Notification.find({ userId: firebaseUid })
      .sort({ createdAt: -1 })
      .exec();

    return res.json({
      success: true,
      data: notifications,
    });
  } catch (error: any) {
    console.error('Error fetching notifications:', error);
    return res.status(500).json({ error: 'Failed to fetch notifications', details: error.message });
  }
});

/**
 * Mark notification as read
 * POST /api/notifications/:notificationId/read
 */
router.post('/:notificationId/read', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;
    const { notificationId } = req.params;

    const notification = await Notification.findById(notificationId);
    if (!notification) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    // Verify the notification belongs to the user
    if (notification.userId !== firebaseUid) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    notification.read = true;
    await notification.save();

    return res.json({
      success: true,
      message: 'Notification marked as read',
    });
  } catch (error: any) {
    console.error('Error marking notification as read:', error);
    return res.status(500).json({ error: 'Failed to mark notification as read', details: error.message });
  }
});

/**
 * Mark all notifications as read
 * POST /api/notifications/read-all
 */
router.post('/read-all', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;

    await Notification.updateMany(
      { userId: firebaseUid, read: false },
      { read: true }
    );

    return res.json({
      success: true,
      message: 'All notifications marked as read',
    });
  } catch (error: any) {
    console.error('Error marking all notifications as read:', error);
    return res.status(500).json({ error: 'Failed to mark all notifications as read', details: error.message });
  }
});

export default router;

