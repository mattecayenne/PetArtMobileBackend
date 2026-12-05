function extractGalleryFilename(imageUrl: string): string | null {
  if (!imageUrl) return null;

  // Remove any auth token query params for normalization
  const [baseWithoutQuery] = imageUrl.split('?');

  if (baseWithoutQuery.includes('/api/gallery/serve/')) {
    return baseWithoutQuery.split('/api/gallery/serve/')[1];
  }

  if (imageUrl.includes('/api/gallery/r2')) {
    try {
      const parsedUrl = new URL(imageUrl);
      const key = parsedUrl.searchParams.get('key');
      if (key) {
        const decodedKey = decodeURIComponent(key);
        const segments = decodedKey.split('/');
        return segments[segments.length - 1] || null;
      }
    } catch (error) {
      // Ignore URL parse errors
    }
  }

  if (imageUrl.includes('.r2.dev/')) {
    const parts = imageUrl.split('.r2.dev/');
    if (parts.length >= 2) {
      const key = parts.slice(1).join('.r2.dev/');
      const segments = key.split('/');
      return segments[segments.length - 1] || null;
    }
  }

  return null;
}
import express, { Request, Response } from 'express';
import mongoose from 'mongoose';
import { ArtPost, Report, User, GeneratedImage, Notification } from '../models';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';
import { filterBadWords } from '../lib/badWordFilter';

const router = express.Router();

/**
 * Check if MongoDB is connected
 */
function isMongoDBConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

const UNLOCK_THRESHOLD = 3; // 3 art generations required to unlock creators space
const REPORT_THRESHOLD = 3; // 3+ reports = hold

/**
 * Get user's art generation count and unlock status
 * GET /api/creators-space/status
 */
router.get('/status', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const firebaseUid = req.user.uid;

    // Get or create user - also check by email if firebaseUid not found
    let user;
    try {
      user = await User.findOne({ firebaseUid });
      
      if (!user && req.user?.email_verified === true && req.user.email) {
        // Try to find by email and link firebaseUid
        user = await User.findOne({ email: req.user.email, firebaseUid: null });
        if (user && !user.firebaseUid) {
          console.log(`🔄 Linking existing user ${user._id} (email: ${user.email}) to Firebase UID: ${firebaseUid}`);
          try {
            user.firebaseUid = firebaseUid;
            await user.save();
          } catch (saveError: any) {
            // If save fails (e.g., duplicate firebaseUid), log and continue
            console.error('⚠️ Failed to link firebaseUid to user:', saveError.message);
            // Try to find user by firebaseUid again in case it was created elsewhere
            user = await User.findOne({ firebaseUid });
          }
        }
      }
      
      if (!user) {
        // User doesn't exist in our DB yet, create them
        try {
          user = await User.create({
            firebaseUid,
            email: req.user?.email || undefined,
            artGenerationsCount: 0,
          });
        } catch (createError: any) {
          // If creation fails (e.g., duplicate), try to find existing user
          if (createError.code === 11000 || createError.message?.includes('duplicate')) {
            console.log('⚠️ User creation failed due to duplicate, trying to find existing user...');
            user = await User.findOne({ firebaseUid });
          }
          if (!user) {
            throw createError;
          }
        }
      } else {
        // Ensure email is set if available
        if (req.user?.email && !user.email) {
          try {
            user.email = req.user.email;
            await user.save();
          } catch (saveError: any) {
            // If email update fails (e.g., duplicate email), log and continue
            console.error('⚠️ Failed to update user email:', saveError.message);
          }
        }
      }
    } catch (userError: any) {
      console.error('Error finding/creating user:', userError);
      return res.status(500).json({ 
        error: 'Failed to get user', 
        details: userError.message 
      });
    }

    if (!user) {
      return res.status(500).json({ error: 'Failed to get or create user' });
    }

    // Count actual gallery images (check both Firebase UID and MongoDB ObjectId for backward compatibility)
    let galleryCount = 0;
    try {
      const userIds = [firebaseUid];
      if (user) {
        userIds.push(user._id.toString());
      }
      galleryCount = await GeneratedImage.countDocuments({ userId: { $in: userIds } });
    } catch (countError: any) {
      console.error('Error counting gallery images:', countError);
      // Continue with 0 count if counting fails
    }

    // Update user's count if it's different
    try {
      if (user.artGenerationsCount !== galleryCount) {
        user.artGenerationsCount = galleryCount;
        await user.save();
      }
    } catch (updateError: any) {
      console.error('⚠️ Failed to update user art generation count:', updateError.message);
      // Continue with existing count if update fails
    }

    const isUnlocked = galleryCount >= UNLOCK_THRESHOLD;
    const remaining = Math.max(0, UNLOCK_THRESHOLD - galleryCount);

    return res.json({
      success: true,
      data: {
        isUnlocked,
        artGenerationsCount: galleryCount,
        remainingGenerations: remaining,
        threshold: UNLOCK_THRESHOLD,
        hold: user.hold || false,
        banned: user.banned || false,
      },
    });
  } catch (error: any) {
    console.error('Error getting creators space status:', error);
    console.error('Error stack:', error.stack);
    return res.status(500).json({ 
      error: 'Failed to get status', 
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * Get all art posts (for creators space feed)
 * GET /api/creators-space/posts
 */
router.get('/posts', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    // Get active posts, sorted by newest first
    const posts = await ArtPost.find({ isActive: true })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .exec();

    // Get user info for each post
    const postsWithUserInfo = await Promise.all(
      posts.map(async (post) => {
        const user = await User.findOne({ firebaseUid: post.userId });
        return {
          ...post.toObject(),
          creatorName: user?.name || 'Anonymous',
          creatorAvatar: user?.profilePhoto || user?.avatar || null,
        };
      })
    );

    return res.json({
      success: true,
      data: postsWithUserInfo,
      pagination: {
        page,
        limit,
        total: await ArtPost.countDocuments({ isActive: true }),
      },
    });
  } catch (error: any) {
    console.error('Error fetching art posts:', error);
    return res.status(500).json({ error: 'Failed to fetch posts', details: error.message });
  }
});

/**
 * Get posts by a specific user
 * GET /api/creators-space/posts/user/:userId
 */
router.get('/posts/user/:userId', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { userId } = req.params;
    const posts = await ArtPost.find({ userId, isActive: true })
      .sort({ createdAt: -1 })
      .exec();

    const user = await User.findOne({ firebaseUid: userId });

    return res.json({
      success: true,
      data: posts.map(post => ({
        ...post.toObject(),
        creatorName: user?.name || 'Anonymous',
        creatorAvatar: user?.profilePhoto || user?.avatar || null,
      })),
    });
  } catch (error: any) {
    console.error('Error fetching user posts:', error);
    return res.status(500).json({ error: 'Failed to fetch user posts', details: error.message });
  }
});

/**
 * Get posted image IDs for current user
 * GET /api/creators-space/posts/my-image-ids
 */
router.get('/posts/my-image-ids', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;

    // Get all active posts by this user
    const userPosts = await ArtPost.find({
      userId: firebaseUid,
      isActive: true
    }).select('imageId').exec();

    // Extract imageIds (these are MongoDB _ids of GeneratedImages)
    const postedImageIds = userPosts.map(post => post.imageId);

    return res.json({
      success: true,
      data: postedImageIds,
    });
  } catch (error: any) {
    console.error('Error fetching posted image IDs:', error);
    return res.status(500).json({
      error: 'Failed to fetch posted image IDs',
      details: error.message
    });
  }
});

/**
 * Get user's liked posts
 * GET /api/creators-space/posts/liked
 */
router.get('/posts/liked', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    // Check MongoDB connection
    if (!isMongoDBConnected()) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    const firebaseUid = req.user.uid;

    // Find all posts where the user's ID is in the likedBy array
    const posts = await ArtPost.find({
      isActive: true,
      likedBy: firebaseUid,
    })
      .sort({ createdAt: -1 })
      .exec();

    // Get user info for each post
    const postsWithUserInfo = await Promise.all(
      posts.map(async (post) => {
        const user = await User.findOne({ firebaseUid: post.userId });
        return {
          ...post.toObject(),
          creatorName: user?.name || 'Anonymous',
          creatorAvatar: user?.profilePhoto || user?.avatar || null,
        };
      })
    );

    return res.json({
      success: true,
      data: postsWithUserInfo,
    });
  } catch (error: any) {
    console.error('Error getting liked posts:', error);
    return res.status(500).json({ error: 'Failed to get liked posts', details: error.message });
  }
});

/**
 * Post art to creators space
 * POST /api/creators-space/posts
 */
router.post('/posts', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;
    const { imageId, imageUrl, description, styleId, styleName } = req.body;

    if (!description) {
      return res.status(400).json({ error: 'description is required' });
    }

    if (!imageId && !imageUrl) {
      return res.status(400).json({ error: 'imageId or imageUrl is required' });
    }

    // Get or create user - also check by email if firebaseUid not found
    let user = await User.findOne({ firebaseUid });
    if (!user && req.user?.email_verified === true && req.user.email) {
      // Try to find by email and link firebaseUid
      user = await User.findOne({ email: req.user.email, firebaseUid: null });
      if (user && !user.firebaseUid) {
        console.log(`🔄 Linking existing user ${user._id} (email: ${user.email}) to Firebase UID: ${firebaseUid}`);
        user.firebaseUid = firebaseUid;
        await user.save();
      }
    }
    if (!user) {
      user = await User.create({ 
        firebaseUid, 
        email: req.user?.email || undefined,
        artGenerationsCount: 0 
      });
    } else {
      // Ensure email is set if available
      if (req.user?.email && !user.email) {
        user.email = req.user.email;
        await user.save();
      }
    }

    // Check if user is banned
    if (user.banned) {
      return res.status(403).json({ error: 'Account is banned' });
    }

    // Check if user is on hold
    if (user.hold) {
      return res.status(403).json({ 
        error: 'Your account is on hold. Please contact support.',
        holdReason: user.holdReason,
      });
    }

    // Prepare user IDs for queries (Firebase UID and MongoDB ObjectId for backward compatibility)
    const userIds = [firebaseUid];
    if (user) {
      userIds.push(user._id.toString());
    }
    
    // Check if creators space is unlocked (check both Firebase UID and MongoDB ObjectId for backward compatibility)
    const galleryCount = await GeneratedImage.countDocuments({ userId: { $in: userIds } });
    if (galleryCount < UNLOCK_THRESHOLD) {
      return res.status(403).json({ 
        error: 'Creators space is locked',
        remainingGenerations: UNLOCK_THRESHOLD - galleryCount,
      });
    }

    // Verify image exists and belongs to user
    // Handle both MongoDB ObjectId and local frontend IDs by also accepting imageUrl
    let image;
    const mongoose = require('mongoose');
    
    // Try to find image by ID first (if it's a valid MongoDB ObjectId)
    if (imageId) {
      if (mongoose.Types.ObjectId.isValid(imageId)) {
        image = await GeneratedImage.findById(imageId);
      }
    }
    
    // If not found by ID, try to find by imageUrl (for local frontend IDs)
    if (!image && imageUrl) {
      // Normalize imageUrl (remove query params and tokens for matching)
      const normalizedUrl = imageUrl.split('?')[0];
      
      // Try exact match first (check both Firebase UID and MongoDB ObjectId for backward compatibility)
      image = await GeneratedImage.findOne({ 
        userId: { $in: userIds },
        imageUrl: normalizedUrl
      });
      
      // If not found, try matching the base URL (without path variations)
      if (!image) {
        const filename = extractGalleryFilename(imageUrl);
        if (filename) {
          const userImages = await GeneratedImage.find({ userId: { $in: userIds } }).exec();
          image = userImages.find(img => {
            const imgUrl = img.imageUrl.split('?')[0];
            return imgUrl.includes(filename) || imgUrl.endsWith(filename);
          });
        }
      }
      
      // If still not found, try fuzzy matching on the URL
      if (!image) {
        image = await GeneratedImage.findOne({ 
          userId: { $in: userIds },
          imageUrl: { $regex: normalizedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
        }).sort({ createdAt: -1 });
      }
    }
    
    if (!image) {
      console.error('Image not found:', { imageId, imageUrl, firebaseUid });
      // Log all user's images for debugging (check both Firebase UID and MongoDB ObjectId)
      const allUserImages = await GeneratedImage.find({ userId: { $in: userIds } })
        .limit(10)
        .select('_id imageUrl')
        .exec();
      console.error('User has these images:', allUserImages.map(img => ({ id: img._id, url: img.imageUrl?.substring(0, 80) })));
      
      return res.status(404).json({ 
        error: 'Image not found. Please ensure the image is saved to your gallery first.',
        hint: 'Try saving the image to your gallery from the Gallery tab before posting it.'
      });
    }
    
    // Check if image belongs to user (accept both Firebase UID and MongoDB ObjectId)
    if (!userIds.includes(image.userId)) {
      return res.status(403).json({ error: 'Image does not belong to user' });
    }

    // Check if this image is already posted (use MongoDB _id for checking)
    // Only check for active posts
    const existingPost = await ArtPost.findOne({ 
      imageId: image._id.toString(), 
      userId: firebaseUid,
      isActive: true
    });
    if (existingPost) {
      return res.status(400).json({ error: 'This image is already posted' });
    }

    // Filter bad words from description
    const filteredDescription = filterBadWords(description);

    // Create art post (use MongoDB _id, not the frontend ID)
    const artPost = await ArtPost.create({
      userId: firebaseUid,
      imageId: image._id.toString(), // Use MongoDB _id
      imageUrl: image.imageUrl,
      styleId: styleId || undefined,
      styleName: styleName || undefined,
      description: filteredDescription,
      likes: 0,
      likedBy: [],
      reports: 0,
      reportedBy: [],
      isActive: true,
    });

    return res.json({
      success: true,
      data: artPost,
    });
  } catch (error: any) {
    console.error('Error creating art post:', error);
    return res.status(500).json({ error: 'Failed to create post', details: error.message });
  }
});

/**
 * Like/unlike an art post
 * POST /api/creators-space/posts/:postId/like
 */
router.post('/posts/:postId/like', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;
    const { postId } = req.params;

    const post = await ArtPost.findById(postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const isLiked = post.likedBy.includes(firebaseUid);

    if (isLiked) {
      // Unlike
      post.likedBy = post.likedBy.filter(id => id !== firebaseUid);
      post.likes = Math.max(0, post.likes - 1);
    } else {
      // Like
      post.likedBy.push(firebaseUid);
      post.likes = post.likes + 1;
    }

    await post.save();

    return res.json({
      success: true,
      data: {
        likes: post.likes,
        isLiked: !isLiked,
      },
    });
  } catch (error: any) {
    console.error('Error liking post:', error);
    return res.status(500).json({ error: 'Failed to like post', details: error.message });
  }
});

/**
 * Report an art post
 * POST /api/creators-space/posts/:postId/report
 */
router.post('/posts/:postId/report', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const firebaseUid = req.user.uid;
    const { postId } = req.params;
    const { reason } = req.body;

    const post = await ArtPost.findById(postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    // Check if user already reported this post
    if (post.reportedBy.includes(firebaseUid)) {
      return res.status(400).json({ error: 'You have already reported this post' });
    }

    // Add report
    post.reportedBy.push(firebaseUid);
    post.reports = post.reports + 1;
    await post.save();

    // Create report record
    await Report.create({
      artPostId: postId,
      reportedBy: firebaseUid,
      reason: reason || undefined,
      status: 'pending',
    });

    // If reports >= threshold, put user on hold
    if (post.reports >= REPORT_THRESHOLD) {
      const user = await User.findOne({ firebaseUid: post.userId });
      if (user && !user.hold) {
        user.hold = true;
        user.holdReason = `Post received ${post.reports} reports`;
        await user.save();

        // Create notification
        await Notification.create({
          userId: post.userId,
          type: 'hold',
          headline: 'Account on Hold',
          paragraphs: [
            `Your post has received ${post.reports} reports and your account has been placed on hold.`,
            'You will not be able to post new art until an admin reviews your case.',
            'Please contact support if you believe this is an error.',
          ],
        });
      }
    }

    return res.json({
      success: true,
      message: 'Post reported successfully',
    });
  } catch (error: any) {
    console.error('Error reporting post:', error);
    return res.status(500).json({ error: 'Failed to report post', details: error.message });
  }
});

export default router;
