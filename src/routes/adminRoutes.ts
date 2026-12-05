import express, { Request, Response } from 'express';
import mongoose from 'mongoose';
import { ArtPost, Report, User, Notification, GeneratedImage, AdminOrderTracking, AdminOrderStatus, ShippingCarrier } from '../models';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';
import { verifyAdmin } from '../lib/adminAuth';

const router = express.Router();

/**
 * Check if MongoDB is connected
 */
function isMongoDBConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

// Configure the initial administrators with ADMIN_UIDS.
router.use(verifyFirebaseToken);
router.use(verifyAdmin);

/**
 * Get all reports
 * GET /api/admin/reports
 */
router.get('/reports', async (req: Request, res: Response) => {
  try {
    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const status = req.query.status as string || 'pending';
    const reports = await Report.find({ status })
      .sort({ createdAt: -1 })
      .exec();
    
    console.log(`📊 Admin: Found ${reports.length} reports with status: ${status}`);

    // Get art post and user info for each report
    const reportsWithDetails = await Promise.all(
      reports.map(async (report) => {
        const artPost = await ArtPost.findById(report.artPostId);
        const reportedByUser = await User.findOne({ firebaseUid: report.reportedBy });
        const postOwner = artPost ? await User.findOne({ firebaseUid: artPost.userId }) : null;

        return {
          ...report.toObject(),
          artPost: artPost ? {
            ...artPost.toObject(),
            creatorName: postOwner?.name || 'Anonymous',
            creatorAvatar: postOwner?.profilePhoto || postOwner?.avatar || null,
          } : null,
          reportedByUser: reportedByUser ? {
            name: reportedByUser.name,
            email: reportedByUser.email,
          } : null,
        };
      })
    );

    return res.json({
      success: true,
      data: reportsWithDetails,
    });
  } catch (error: any) {
    console.error('Error fetching reports:', error);
    return res.status(500).json({ error: 'Failed to fetch reports', details: error.message });
  }
});

/**
 * Get report by ID
 * GET /api/admin/reports/:reportId
 */
router.get('/reports/:reportId', async (req: Request, res: Response) => {
  try {
    const { reportId } = req.params;
    const report = await Report.findById(reportId);
    
    if (!report) {
      return res.status(404).json({ error: 'Report not found' });
    }

    const artPost = await ArtPost.findById(report.artPostId);
    const reportedByUser = await User.findOne({ firebaseUid: report.reportedBy });
    const postOwner = artPost ? await User.findOne({ firebaseUid: artPost.userId }) : null;

    return res.json({
      success: true,
      data: {
        ...report.toObject(),
        artPost: artPost ? {
          ...artPost.toObject(),
          creatorName: postOwner?.name || 'Anonymous',
          creatorAvatar: postOwner?.profilePhoto || postOwner?.avatar || null,
        } : null,
        reportedByUser: reportedByUser ? {
          name: reportedByUser.name,
          email: reportedByUser.email,
        } : null,
      },
    });
  } catch (error: any) {
    console.error('Error fetching report:', error);
    return res.status(500).json({ error: 'Failed to fetch report', details: error.message });
  }
});

/**
 * Get all art posts (admin)
 * GET /api/admin/posts
 */
router.get('/posts', async (req: Request, res: Response) => {
  try {
    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      console.error('❌ MongoDB not connected when fetching posts');
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const skip = (page - 1) * limit;
    // Handle query parameter - it comes as a string from URL
    const showArchivedParam = req.query.showArchived;
    const showArchived = showArchivedParam === 'true' || showArchivedParam === 'True' || showArchivedParam === '1';

    console.log(`📋 Admin fetching posts - showArchived: ${showArchived}, page: ${page}, limit: ${limit}`);

    // Build query
    const query: any = {};
    if (showArchived) {
      // When showing archived, only get archived posts
      query.isActive = false;
    } else {
      // When showing active, only get active posts
      query.isActive = true;
    }

    const posts = await ArtPost.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .exec();

    console.log(`✅ Found ${posts.length} posts matching query`);

    // Get user info for each post
    const postsWithUserInfo = await Promise.all(
      posts.map(async (post) => {
        try {
          const user = await User.findOne({ firebaseUid: post.userId });
          return {
            ...post.toObject(),
            creatorName: user?.name || 'Anonymous',
            creatorAvatar: user?.profilePhoto || user?.avatar || null,
            creatorEmail: user?.email || null,
          };
        } catch (userError: any) {
          console.error(`⚠️ Error fetching user for post ${post._id}:`, userError.message);
          // Return post without user info if user lookup fails
          return {
            ...post.toObject(),
            creatorName: 'Anonymous',
            creatorAvatar: null,
            creatorEmail: null,
          };
        }
      })
    );

    const total = await ArtPost.countDocuments(query);
    const totalArchived = await ArtPost.countDocuments({ isActive: false });
    const totalActive = await ArtPost.countDocuments({ isActive: true });

    console.log(`📊 Post counts - Total: ${total}, Active: ${totalActive}, Archived: ${totalArchived}`);

    return res.json({
      success: true,
      data: postsWithUserInfo,
      pagination: {
        page,
        limit,
        total,
        totalActive,
        totalArchived,
      },
    });
  } catch (error: any) {
    console.error('❌ Error fetching posts:', error);
    console.error('❌ Error stack:', error.stack);
    return res.status(500).json({ 
      error: 'Failed to fetch posts', 
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * Archive art post (set isActive to false)
 * POST /api/admin/posts/:postId/archive
 */
router.post('/posts/:postId/archive', async (req: Request, res: Response) => {
  try {
    const { postId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    const artPost = await ArtPost.findById(postId);
    if (!artPost) {
      return res.status(404).json({ error: 'Post not found' });
    }

    artPost.isActive = false;
    await artPost.save();

    // Create notification for user
    await Notification.create({
      userId: artPost.userId,
      type: 'message',
      headline: 'Art Post Archived',
      paragraphs: [
        'Your art post has been archived by an administrator.',
        'It is no longer visible in the creators space feed.',
      ],
    });

    return res.json({
      success: true,
      message: 'Art post archived successfully',
    });
  } catch (error: any) {
    console.error('Error archiving art post:', error);
    return res.status(500).json({ error: 'Failed to archive art post', details: error.message });
  }
});

/**
 * Unarchive art post (set isActive to true)
 * POST /api/admin/posts/:postId/unarchive
 */
router.post('/posts/:postId/unarchive', async (req: Request, res: Response) => {
  try {
    const { postId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    const artPost = await ArtPost.findById(postId);
    if (!artPost) {
      return res.status(404).json({ error: 'Post not found' });
    }

    artPost.isActive = true;
    await artPost.save();

    // Create notification for user
    await Notification.create({
      userId: artPost.userId,
      type: 'message',
      headline: 'Art Post Restored',
      paragraphs: [
        'Your art post has been restored by an administrator.',
        'It is now visible in the creators space feed again.',
      ],
    });

    return res.json({
      success: true,
      message: 'Art post unarchived successfully',
    });
  } catch (error: any) {
    console.error('Error unarchiving art post:', error);
    return res.status(500).json({ error: 'Failed to unarchive art post', details: error.message });
  }
});

/**
 * Remove art (set isActive to false)
 * POST /api/admin/posts/:postId/remove
 */
router.post('/posts/:postId/remove', async (req: Request, res: Response) => {
  try {
    const { postId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    const artPost = await ArtPost.findById(postId);
    if (!artPost) {
      return res.status(404).json({ error: 'Post not found' });
    }

    artPost.isActive = false;
    await artPost.save();

    // Create notification for user
    await Notification.create({
      userId: artPost.userId,
      type: 'message',
      headline: 'Art Post Removed',
      paragraphs: [
        'Your art post has been removed by an administrator.',
        'If you believe this is an error, please contact support.',
      ],
    });

    return res.json({
      success: true,
      message: 'Art post removed successfully',
    });
  } catch (error: any) {
    console.error('Error removing art post:', error);
    return res.status(500).json({ error: 'Failed to remove art post', details: error.message });
  }
});

/**
 * Delete art post permanently
 * DELETE /api/admin/posts/:postId
 */
router.delete('/posts/:postId', async (req: Request, res: Response) => {
  try {
    const { postId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    const artPost = await ArtPost.findById(postId);
    if (!artPost) {
      return res.status(404).json({ error: 'Post not found' });
    }

    // Delete the post permanently
    await ArtPost.findByIdAndDelete(postId);

    // Create notification for user
    await Notification.create({
      userId: artPost.userId,
      type: 'message',
      headline: 'Art Post Deleted',
      paragraphs: [
        'Your art post has been permanently deleted by an administrator.',
        'If you believe this is an error, please contact support.',
      ],
    });

    return res.json({
      success: true,
      message: 'Art post deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting art post:', error);
    return res.status(500).json({ error: 'Failed to delete art post', details: error.message });
  }
});

/**
 * Remove hold from user (and clear reports)
 * POST /api/admin/users/:userId/remove-hold
 */
router.post('/users/:userId/remove-hold', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // Use firebaseUid if available, otherwise use _id
    const effectiveUserId = user.firebaseUid || user._id.toString();

    user.hold = false;
    user.holdReason = undefined;
    user.holdUntil = undefined;
    await user.save();

    // Clear all reports for user's posts
    const userPosts = await ArtPost.find({ userId: effectiveUserId });
    for (const post of userPosts) {
      post.reports = 0;
      post.reportedBy = [];
      await post.save();

      // Mark reports as resolved
      await Report.updateMany(
        { artPostId: post._id.toString(), status: 'pending' },
        { 
          status: 'resolved',
          resolvedBy: adminUid,
          resolvedAt: new Date(),
        }
      );
    }

    // Create notification
    await Notification.create({
      userId: effectiveUserId,
      type: 'hold_removed',
      headline: 'Hold Removed',
      paragraphs: [
        'The hold on your account has been removed.',
        'You can now post art to the creators space again.',
      ],
    });

    return res.json({
      success: true,
      message: 'Hold removed and reports cleared',
    });
  } catch (error: any) {
    console.error('Error removing hold:', error);
    return res.status(500).json({ error: 'Failed to remove hold', details: error.message });
  }
});

/**
 * Add hold to user
 * POST /api/admin/users/:userId/add-hold
 */
router.post('/users/:userId/add-hold', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { reason, holdUntil } = req.body;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // Use firebaseUid if available, otherwise use _id
    const effectiveUserId = user.firebaseUid || user._id.toString();

    user.hold = true;
    user.holdReason = reason || 'Account placed on hold by administrator';
    if (holdUntil) {
      user.holdUntil = new Date(holdUntil);
    }
    await user.save();

    // Create notification
    await Notification.create({
      userId: effectiveUserId,
      type: 'hold',
      headline: 'Account on Hold',
      paragraphs: [
        'Your account has been placed on hold.',
        reason || 'Please contact support for more information.',
      ],
    });

    return res.json({
      success: true,
      message: 'Hold added to user',
    });
  } catch (error: any) {
    console.error('Error adding hold:', error);
    return res.status(500).json({ error: 'Failed to add hold', details: error.message });
  }
});

/**
 * Get all users (only Firebase authenticated users)
 * GET /api/admin/users
 */
router.get('/users', async (req: Request, res: Response) => {
  try {
    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const skip = (page - 1) * limit;

    // Only fetch users with firebaseUid (Firebase authenticated users)
    const users = await User.find({ firebaseUid: { $exists: true, $ne: null } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .exec();
    
    console.log(`📊 Admin: Found ${users.length} users (page ${page}, limit ${limit})`);

    // Get additional stats for each user
    const usersWithStats = await Promise.all(
      users.map(async (user) => {
        const firebaseUid = user.firebaseUid || '';
        const postCount = await ArtPost.countDocuments({ userId: firebaseUid });
        const userPosts = await ArtPost.find({ userId: firebaseUid }).distinct('_id');
        const reportCount = await Report.countDocuments({ 
          artPostId: { $in: userPosts },
          status: 'pending',
        });

            // Explicitly include all fields, especially email
            return {
              _id: user._id.toString(),
              firebaseUid: user.firebaseUid,
              email: user.email || undefined,
              phone: user.phone || undefined,
              name: user.name || undefined,
              avatar: user.avatar || undefined,
              profilePhoto: user.profilePhoto || undefined,
              isAdmin: user.isAdmin || false,
              strikes: user.strikes || 0,
              banned: user.banned || false,
              bannedAt: user.bannedAt,
              bannedBy: user.bannedBy,
              bannedIp: user.bannedIp,
              bannedDeviceId: user.bannedDeviceId,
              hold: user.hold || false,
              holdReason: user.holdReason,
              holdUntil: user.holdUntil,
              artGenerationsCount: user.artGenerationsCount || 0,
              lastIpAddress: user.lastIpAddress,
              deviceIds: user.deviceIds || [],
              createdAt: user.createdAt,
              updatedAt: user.updatedAt,
              postCount,
              pendingReports: reportCount,
            };
      })
    );

    // Count total Firebase users
    const totalFirebaseUsers = await User.countDocuments({ firebaseUid: { $exists: true, $ne: null } });

    return res.json({
      success: true,
      data: usersWithStats,
      pagination: {
        page,
        limit,
        total: totalFirebaseUsers,
      },
    });
  } catch (error: any) {
    console.error('Error fetching users:', error);
    return res.status(500).json({ error: 'Failed to fetch users', details: error.message });
  }
});

/**
 * Get user by ID
 * GET /api/admin/users/:userId
 */
router.get('/users/:userId', async (req: Request, res: Response) => {
  try {
    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const { userId } = req.params;
    console.log(`📊 Admin: Looking up user with Firebase UID: ${userId}`);
    const user = await User.findOne({ firebaseUid: userId });
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const postCount = await ArtPost.countDocuments({ userId });
    const reports = await Report.find({
      artPostId: { $in: await ArtPost.find({ userId }).distinct('_id') },
    });

    return res.json({
      success: true,
      data: {
        ...user.toObject(),
        postCount,
        reports: reports.map(r => r.toObject()),
      },
    });
  } catch (error: any) {
    console.error('Error fetching user:', error);
    return res.status(500).json({ error: 'Failed to fetch user', details: error.message });
  }
});

/**
 * Give user a strike
 * POST /api/admin/users/:userId/add-strike
 */
router.post('/users/:userId/add-strike', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { reason } = req.body;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // Use firebaseUid if available, otherwise use _id
    const effectiveUserId = user.firebaseUid || user._id.toString();

    user.strikes = Math.min(user.strikes + 1, 3); // Max 3 strikes
    await user.save();

    // If 3 strikes, ban user
    if (user.strikes >= 3) {
      user.banned = true;
      user.bannedAt = new Date();
      user.bannedBy = adminUid;
      await user.save();

      await Notification.create({
        userId: effectiveUserId,
        type: 'ban',
        headline: 'Account Banned',
        paragraphs: [
          'Your account has been banned due to 3 strikes.',
          'You will not be able to access the app.',
        ],
      });
    } else {
      await Notification.create({
        userId: effectiveUserId,
        type: 'strike',
        headline: 'Strike Added',
        paragraphs: [
          `You have received a strike. You now have ${user.strikes} strike(s).`,
          reason || 'Please review our community guidelines.',
          '3 strikes will result in a permanent ban.',
        ],
      });
    }

    return res.json({
      success: true,
      message: `Strike added. User now has ${user.strikes} strike(s).`,
      strikes: user.strikes,
      banned: user.banned,
    });
  } catch (error: any) {
    console.error('Error adding strike:', error);
    return res.status(500).json({ error: 'Failed to add strike', details: error.message });
  }
});

/**
 * Remove strike from user
 * POST /api/admin/users/:userId/remove-strike
 */
router.post('/users/:userId/remove-strike', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // Use firebaseUid if available, otherwise use _id
    const effectiveUserId = user.firebaseUid || user._id.toString();

    user.strikes = Math.max(user.strikes - 1, 0);
    await user.save();

    await Notification.create({
      userId: effectiveUserId,
      type: 'message',
      headline: 'Strike Removed',
      paragraphs: [
        `A strike has been removed from your account. You now have ${user.strikes} strike(s).`,
      ],
    });

    return res.json({
      success: true,
      message: `Strike removed. User now has ${user.strikes} strike(s).`,
      strikes: user.strikes,
    });
  } catch (error: any) {
    console.error('Error removing strike:', error);
    return res.status(500).json({ error: 'Failed to remove strike', details: error.message });
  }
});

/**
 * Ban user
 * POST /api/admin/users/:userId/ban
 */
router.post('/users/:userId/ban', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { reason, ipAddress, deviceId } = req.body;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // Use firebaseUid if available, otherwise use _id
    const effectiveUserId = user.firebaseUid || user._id.toString();

    user.banned = true;
    user.bannedAt = new Date();
    user.bannedBy = adminUid;
    if (ipAddress) {
      user.bannedIp = ipAddress;
    }
    if (deviceId) {
      user.bannedDeviceId = deviceId;
      if (!user.deviceIds.includes(deviceId)) {
        user.deviceIds.push(deviceId);
      }
    }
    await user.save();

    await Notification.create({
      userId: effectiveUserId,
      type: 'ban',
      headline: 'Account Banned',
      paragraphs: [
        'Your account has been banned.',
        reason || 'You will not be able to access the app.',
      ],
    });

    return res.json({
      success: true,
      message: 'User banned successfully',
    });
  } catch (error: any) {
    console.error('Error banning user:', error);
    return res.status(500).json({ error: 'Failed to ban user', details: error.message });
  }
});

/**
 * Unban user
 * POST /api/admin/users/:userId/unban
 */
router.post('/users/:userId/unban', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // Use firebaseUid if available, otherwise use _id
    const effectiveUserId = user.firebaseUid || user._id.toString();

    user.banned = false;
    user.bannedAt = undefined;
    user.bannedBy = undefined;
    user.bannedIp = undefined;
    user.bannedDeviceId = undefined;
    await user.save();

    await Notification.create({
      userId: effectiveUserId,
      type: 'unban',
      headline: 'Account Unbanned',
      paragraphs: [
        'Your account has been unbanned.',
        'You can now access the app again.',
      ],
    });

    return res.json({
      success: true,
      message: 'User unbanned successfully',
    });
  } catch (error: any) {
    console.error('Error unbanning user:', error);
    return res.status(500).json({ error: 'Failed to unban user', details: error.message });
  }
});


/**
 * Make a user an admin (requires existing admin access)
 * POST /api/admin/users/:userId/make-admin
 */
router.post('/users/:userId/make-admin', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const mongoose = require('mongoose');

    // Try to find user by firebaseUid first, then by MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.isAdmin = true;
    await user.save();

    return res.json({
      success: true,
      message: `User ${user.email || user.firebaseUid || user._id} is now an admin`,
    });
  } catch (error: any) {
    console.error('Error making user admin:', error);
    return res.status(500).json({ error: 'Failed to make user admin', details: error.message });
  }
});

/**
 * Remove admin status from a user
 * POST /api/admin/users/:userId/remove-admin
 */
router.post('/users/:userId/remove-admin', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const adminUid = (req as AuthenticatedRequest).user?.uid;
    const mongoose = require('mongoose');

    // Prevent user from removing their own admin status
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (user.firebaseUid === adminUid) {
      return res.status(400).json({ error: 'Cannot remove your own admin status' });
    }

    user.isAdmin = false;
    await user.save();

    return res.json({
      success: true,
      message: `Admin status removed from user ${user.email || user.firebaseUid || user._id}`,
    });
  } catch (error: any) {
    console.error('Error removing admin status:', error);
    return res.status(500).json({ error: 'Failed to remove admin status', details: error.message });
  }
});

/**
 * Delete all non-Firebase users (users without firebaseUid)
 * DELETE /api/admin/users/cleanup-non-firebase
 */
router.delete('/users/cleanup-non-firebase', async (req: Request, res: Response) => {
  try {
    // Find all users without firebaseUid
    const nonFirebaseUsers = await User.find({ 
      $or: [
        { firebaseUid: { $exists: false } },
        { firebaseUid: null },
        { firebaseUid: '' }
      ]
    });

    console.log(`🗑️ Found ${nonFirebaseUsers.length} non-Firebase users to delete`);

    if (nonFirebaseUsers.length === 0) {
      return res.json({
        success: true,
        message: 'No non-Firebase users found',
        deletedCount: 0,
      });
    }

    // Delete all non-Firebase users
    const deleteResult = await User.deleteMany({
      $or: [
        { firebaseUid: { $exists: false } },
        { firebaseUid: null },
        { firebaseUid: '' }
      ]
    });

    console.log(`✅ Deleted ${deleteResult.deletedCount} non-Firebase users`);

    return res.json({
      success: true,
      message: `Successfully deleted ${deleteResult.deletedCount} non-Firebase users`,
      deletedCount: deleteResult.deletedCount,
      deletedUsers: nonFirebaseUsers.map(u => ({
        _id: u._id.toString(),
        email: u.email,
        name: u.name,
      })),
    });
  } catch (error: any) {
    console.error('Error deleting non-Firebase users:', error);
    return res.status(500).json({ 
      error: 'Failed to delete non-Firebase users', 
      details: error.message 
    });
  }
});

/**
 * Get all order tracking entries for a specific user
 * GET /api/admin/order-tracking/user/:userId
 */
router.get('/order-tracking/user/:userId', verifyFirebaseToken, verifyAdmin, async (req: Request, res: Response) => {
  try {
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const { userId } = req.params;
    
    // Find user by firebaseUid or MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    const effectiveUserId = user.firebaseUid || user._id.toString();
    
    // Get all order tracking entries for this user
    // Check both Firebase UID and MongoDB _id to handle all cases
    const orders = await AdminOrderTracking.find({
      $or: [
        { userId: effectiveUserId },
        { userId: user.firebaseUid },
        { userId: user._id.toString() },
      ]
    })
      .sort({ createdAt: -1 })
      .exec();
    
    // Map orders to ensure consistent format
    const mappedOrders = orders.map(order => ({
      id: order._id.toString(),
      userId: order.userId,
      status: order.status,
      trackingUrl: order.trackingUrl,
      carrier: order.carrier,
      imageUrl: order.imageUrl,
      description: order.description,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      shippedAt: order.shippedAt ? order.shippedAt.toISOString() : undefined,
      deliveredAt: order.deliveredAt ? order.deliveredAt.toISOString() : undefined,
    }));
    
    return res.json({
      success: true,
      data: mappedOrders,
    });
  } catch (error: any) {
    console.error('Error fetching order tracking:', error);
    return res.status(500).json({ 
      error: 'Failed to fetch order tracking', 
      details: error.message 
    });
  }
});

/**
 * Create a new order tracking entry for a user
 * POST /api/admin/order-tracking
 */
router.post('/order-tracking', verifyFirebaseToken, verifyAdmin, async (req: Request, res: Response) => {
  try {
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const adminUid = (req as AuthenticatedRequest).user?.uid;
    if (!adminUid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { userId, status, imageUrl, description } = req.body;
    
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    
    // Find user by firebaseUid or MongoDB _id
    let user = await User.findOne({ firebaseUid: userId });
    if (!user && mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Always prefer Firebase UID for consistency, but fallback to MongoDB _id if Firebase UID is not available
    // This ensures orders are stored with the same format that users will use to fetch them
    const effectiveUserId = user.firebaseUid || user._id.toString();
    
    console.log(`📦 Creating order for user. Firebase UID: ${user.firebaseUid}, MongoDB _id: ${user._id.toString()}, Using effectiveUserId: ${effectiveUserId}`);
    
    // Also log what userId was passed in to help debug mismatches
    console.log(`📦 Admin passed userId: ${userId}, will store as: ${effectiveUserId}`);
    
    // Validate status
    if (!Object.values(AdminOrderStatus).includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    
    // Create new order tracking entry
    // Store both Firebase UID and MongoDB _id in userId field for maximum compatibility
    // We'll use Firebase UID as primary, but also store MongoDB _id as a fallback
    const orderTracking = await AdminOrderTracking.create({
      userId: effectiveUserId,
      status: status || AdminOrderStatus.PROCESSING,
      imageUrl,
      description,
      createdBy: adminUid,
    });
    
    // Map to ensure consistent format
    const mappedOrder = {
      id: orderTracking._id.toString(),
      userId: orderTracking.userId,
      status: orderTracking.status,
      trackingUrl: orderTracking.trackingUrl,
      carrier: orderTracking.carrier,
      imageUrl: orderTracking.imageUrl,
      description: orderTracking.description,
      createdAt: orderTracking.createdAt.toISOString(),
      updatedAt: orderTracking.updatedAt.toISOString(),
      shippedAt: orderTracking.shippedAt ? orderTracking.shippedAt.toISOString() : undefined,
      deliveredAt: orderTracking.deliveredAt ? orderTracking.deliveredAt.toISOString() : undefined,
    };
    
    return res.json({
      success: true,
      data: mappedOrder,
    });
  } catch (error: any) {
    console.error('Error creating order tracking:', error);
    return res.status(500).json({ 
      error: 'Failed to create order tracking', 
      details: error.message 
    });
  }
});

/**
 * Update an order tracking entry
 * PUT /api/admin/order-tracking/:orderId
 */
router.put('/order-tracking/:orderId', verifyFirebaseToken, verifyAdmin, async (req: Request, res: Response) => {
  try {
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const { orderId } = req.params;
    const { status, trackingUrl, carrier, imageUrl, description } = req.body;
    
    const orderTracking = await AdminOrderTracking.findById(orderId);
    if (!orderTracking) {
      return res.status(404).json({ error: 'Order tracking not found' });
    }
    
    // Validate status if provided
    if (status && !Object.values(AdminOrderStatus).includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    
    // Validate carrier if provided
    if (carrier && !Object.values(ShippingCarrier).includes(carrier)) {
      return res.status(400).json({ error: 'Invalid carrier' });
    }
    
    // Update fields
    if (status) {
      orderTracking.status = status;
      
      // Set timestamps based on status
      if (status === AdminOrderStatus.SHIPPED && !orderTracking.shippedAt) {
        orderTracking.shippedAt = new Date();
      }
      if (status === AdminOrderStatus.DELIVERED && !orderTracking.deliveredAt) {
        orderTracking.deliveredAt = new Date();
      }
    }
    
    // When status is shipped, trackingUrl and carrier are required
    if (orderTracking.status === AdminOrderStatus.SHIPPED) {
      if (trackingUrl) {
        orderTracking.trackingUrl = trackingUrl;
      }
      if (carrier) {
        orderTracking.carrier = carrier;
      }
      
      if (!orderTracking.trackingUrl || !orderTracking.carrier) {
        return res.status(400).json({ 
          error: 'trackingUrl and carrier are required when status is shipped' 
        });
      }
    }
    
    if (imageUrl !== undefined) {
      orderTracking.imageUrl = imageUrl;
    }
    if (description !== undefined) {
      orderTracking.description = description;
    }
    
    await orderTracking.save();
    
    // Map to ensure consistent format
    const mappedOrder = {
      id: orderTracking._id.toString(),
      userId: orderTracking.userId,
      status: orderTracking.status,
      trackingUrl: orderTracking.trackingUrl,
      carrier: orderTracking.carrier,
      imageUrl: orderTracking.imageUrl,
      description: orderTracking.description,
      createdAt: orderTracking.createdAt.toISOString(),
      updatedAt: orderTracking.updatedAt.toISOString(),
      shippedAt: orderTracking.shippedAt ? orderTracking.shippedAt.toISOString() : undefined,
      deliveredAt: orderTracking.deliveredAt ? orderTracking.deliveredAt.toISOString() : undefined,
    };
    
    return res.json({
      success: true,
      data: mappedOrder,
    });
  } catch (error: any) {
    console.error('Error updating order tracking:', error);
    return res.status(500).json({ 
      error: 'Failed to update order tracking', 
      details: error.message 
    });
  }
});

/**
 * Delete an order tracking entry
 * DELETE /api/admin/order-tracking/:orderId
 */
router.delete('/order-tracking/:orderId', verifyFirebaseToken, verifyAdmin, async (req: Request, res: Response) => {
  try {
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const { orderId } = req.params;
    
    const orderTracking = await AdminOrderTracking.findByIdAndDelete(orderId);
    if (!orderTracking) {
      return res.status(404).json({ error: 'Order tracking not found' });
    }
    
    return res.json({
      success: true,
      message: 'Order tracking deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting order tracking:', error);
    return res.status(500).json({ 
      error: 'Failed to delete order tracking', 
      details: error.message 
    });
  }
});

export default router;
