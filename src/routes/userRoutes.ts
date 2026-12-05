import express, { Request, Response } from 'express';
import multer from 'multer';
import os from 'os';
import { User } from '../models';
import { verifyFirebaseToken, AuthenticatedRequest } from '../lib/firebaseAdmin';
import { uploadImageToR2 } from '../lib/cloudflareR2';

// Helper function to get base URL (same as galleryRoutes)
function getBaseUrl(): string {
  const correctProductionUrl = process.env.API_BASE_URL || 'http://localhost:3001';
  
  if (process.env.NODE_ENV === 'production') {
    return correctProductionUrl;
  }
  
  if (process.env.API_BASE_URL) {
    try {
      const url = new URL(process.env.API_BASE_URL);
      return url.origin;
    } catch (e) {
      // Invalid URL, fall through to auto-detection
    }
  }
  
  // Auto-detect network IP for development
  const networkInterfaces = os.networkInterfaces();
  let ip = 'localhost';
  for (const interfaceName in networkInterfaces) {
    const addresses = networkInterfaces[interfaceName];
    if (addresses) {
      for (const addr of addresses) {
        if (addr.family === 'IPv4' && !addr.internal && addr.address.startsWith('192.168.')) {
          ip = addr.address;
          break;
        }
      }
    }
    if (ip !== 'localhost') break;
  }
  
  const port = process.env.PORT || '3001';
  return `http://${ip}:${port}`;
}

const router = express.Router();

// Configure multer for profile picture uploads (in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit for profile pictures
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

/**
 * Identify or create a user
 * POST /api/users/identify
 * 
 * Accepts: { email, phone, name } or { deviceId }
 * Returns the user's ID to use for subsequent requests
 */
router.post('/identify', verifyFirebaseToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const identity = req.user;
    if (!identity?.uid) return res.status(401).json({ error: 'Unauthorized' });

    const user = await User.findOneAndUpdate(
      { firebaseUid: identity.uid },
      {
        $setOnInsert: {
          firebaseUid: identity.uid,
          ...(identity.email_verified === true && identity.email && { email: identity.email }),
          ...(typeof identity.phone_number === 'string' && { phone: identity.phone_number }),
          ...(typeof identity.name === 'string' && { name: identity.name }),
        },
      },
      { upsert: true, new: true, runValidators: true },
    );

    if (!user) return res.status(500).json({ error: 'Failed to identify user' });

    return res.json({
      success: true,
      data: { userId: user._id.toString(), email: user.email, phone: user.phone, name: user.name },
    });
  } catch (error) {
    console.error('Could not identify authenticated user:', error);
    return res.status(500).json({ error: 'Failed to identify user' });
  }
});

/**
 * Upload profile picture to R2
 * POST /api/users/upload-profile-picture
 */
router.post('/upload-profile-picture', verifyFirebaseToken, upload.single('image'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const firebaseUid = req.user?.uid;
    
    if (!firebaseUid) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    // Generate unique filename
    const timestamp = Date.now();
    const random = Math.random().toString(36).substr(2, 9);
    const fileName = `profile-${firebaseUid}-${timestamp}-${random}.jpg`;
    const key = `profile-pictures/${firebaseUid}/${fileName}`;

    // Upload to R2
    const result = await uploadImageToR2(
      req.file.buffer,
      fileName,
      req.file.mimetype || 'image/jpeg',
      key
    );

    // Build R2 proxy URL (for authentication)
    const baseUrl = getBaseUrl();
    const r2ProxyUrl = `${baseUrl}/api/gallery/r2/${encodeURIComponent(fileName)}?key=${encodeURIComponent(key)}`;

    // Update user profile with R2 URL
    let user = await User.findOne({ firebaseUid });
    if (user) {
      user.avatar = r2ProxyUrl;
      user.profilePhoto = r2ProxyUrl;
      await user.save();
    }

    console.log(`✅ Profile picture uploaded to R2 for user ${firebaseUid}: ${key}`);

    return res.json({
      success: true,
      data: {
        url: r2ProxyUrl,
        key: result.key,
        publicUrl: result.publicUrl,
      },
    });
  } catch (error: any) {
    console.error('Error uploading profile picture:', error);
    return res.status(500).json({
      error: 'Failed to upload profile picture',
      details: error.message,
    });
  }
});

/**
 * Get current user profile (authenticated user)
 * GET /api/users/me
 */
router.get('/me', verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    const firebaseUid = (req as AuthenticatedRequest).user?.uid;
    const identity = (req as AuthenticatedRequest).user;
    const firebaseEmail = identity?.email_verified === true ? identity.email : undefined;
    
    if (!firebaseUid) {
      return res.status(401).json({ 
        error: 'Unauthorized' 
      });
    }

    // Check MongoDB connection
    const mongoose = require('mongoose');
    if (!mongoose.connection || mongoose.connection.readyState !== 1) {
      return res.status(503).json({ 
        error: 'Database unavailable', 
        details: 'MongoDB connection not established' 
      });
    }

    // First, try to find user by firebaseUid (most reliable)
    let user = await User.findOne({ firebaseUid });
    
    // If not found by firebaseUid, try to find by email (to handle legacy users or duplicates)
    if (!user && firebaseEmail) {
      // If multiple users exist with same email, prefer the one with firebaseUid
      const usersWithEmail = await User.find({ email: firebaseEmail, firebaseUid: { $in: [firebaseUid, null] } });
      
      if (usersWithEmail.length > 0) {
        // Prefer user with matching firebaseUid, or first one without firebaseUid
        user = usersWithEmail.find(u => u.firebaseUid === firebaseUid) || 
               usersWithEmail.find(u => !u.firebaseUid) || 
               usersWithEmail[0];
        
        // If found by email but doesn't have firebaseUid, link it (if no other user has this firebaseUid)
        if (user && !user.firebaseUid) {
          const existingUserWithUid = await User.findOne({ firebaseUid });
          if (!existingUserWithUid) {
            try {
              console.log(`🔄 Linking existing user ${user._id} (email: ${user.email}) to Firebase UID: ${firebaseUid}`);
              user.firebaseUid = firebaseUid;
              await user.save();
            } catch (linkError: any) {
              // If linking fails (e.g., duplicate firebaseUid), log and continue with existing user
              console.error('⚠️ Failed to link firebaseUid:', linkError.message);
            }
          }
        }
      }
    }
    
    // If user still doesn't exist, create a new user (this happens when a new Firebase user first accesses the app)
    if (!user) {
      try {
        // Get display name from Firebase user if available
        const firebaseUser = (req as AuthenticatedRequest).user;
        const displayName = firebaseUser?.displayName || firebaseUser?.name || undefined;
        
        user = await User.create({
          firebaseUid,
          email: firebaseEmail || undefined,
          name: displayName || undefined,
        });
        console.log(`✅ New user created in MongoDB with Firebase UID: ${firebaseUid}, email: ${firebaseEmail}`);
      } catch (createError: any) {
        // If creation fails due to duplicate email, try to find existing user
        if (createError.code === 11000 && createError.keyPattern?.email) {
          console.log('⚠️ User creation failed due to duplicate email, trying to find existing user...');
          user = await User.findOne({ firebaseUid });
        }
        // If creation fails due to duplicate firebaseUid, try to find existing user
        if (createError.code === 11000 && createError.keyPattern?.firebaseUid) {
          console.log('⚠️ User creation failed due to duplicate firebaseUid, trying to find existing user...');
          user = await User.findOne({ firebaseUid });
        }
        if (!user) {
          console.error('❌ Failed to create or find user:', createError);
          return res.status(500).json({ 
            error: 'Failed to create user',
            details: createError.message 
          });
        }
      }
    }
    
    // Sync name from Firebase to MongoDB (update if Firebase has a name and MongoDB doesn't, or if they differ)
    const firebaseUser = (req as AuthenticatedRequest).user;
    const firebaseDisplayName = firebaseUser?.displayName || firebaseUser?.name;
    if (firebaseDisplayName) {
      // Update if MongoDB name is missing or different from Firebase
      if (!user.name || user.name !== firebaseDisplayName) {
        try {
          user.name = firebaseDisplayName;
          await user.save();
          console.log(`✅ Synced name from Firebase to MongoDB: ${firebaseDisplayName}`);
        } catch (nameError: any) {
          console.error('⚠️ Failed to sync name from Firebase:', nameError.message);
        }
      }
    }
    
    // Don't try to update email if it would cause a duplicate
    // Only update if email is missing and we can safely set it
    if (firebaseEmail && !user.email) {
      try {
        // Check if another user already has this email
        const existingUserWithEmail = await User.findOne({ 
          email: firebaseEmail,
          _id: { $ne: user._id } // Exclude current user
        });
        
        if (!existingUserWithEmail) {
          user.email = firebaseEmail;
          await user.save();
        } else {
          console.log(`⚠️ Email ${firebaseEmail} already exists for another user, skipping update`);
        }
      } catch (emailError: any) {
        // If email update fails (e.g., duplicate), log and continue
        console.error('⚠️ Failed to update user email:', emailError.message);
      }
    }

    // Count generated images for this user (check both Firebase UID and MongoDB ObjectId for backward compatibility)
    const { GeneratedImage } = await import('../models');
    const userIds = [firebaseUid];
    if (user) {
      userIds.push(user._id.toString());
    }
    const imageCount = await GeneratedImage.countDocuments({ userId: { $in: userIds } });

    // Safety check: If user has 3 or more strikes, automatically ban them
    // This ensures that 3 strikes always equals a ban, even if the flag wasn't set
    const strikes = user.strikes || 0;
    let isBanned = user.banned || false;
    
    if (strikes >= 3 && !isBanned) {
      // User has 3+ strikes but isn't banned - fix this
      user.banned = true;
      user.bannedAt = user.bannedAt || new Date();
      await user.save();
      isBanned = true;
      console.log(`🔒 Auto-banned user ${firebaseUid} due to ${strikes} strikes`);
    }

    return res.json({
      success: true,
      data: {
        id: user._id.toString(),
        firebaseUid: user.firebaseUid,
        email: user.email,
        phone: user.phone,
        name: user.name,
        avatar: user.avatar,
        profilePhoto: user.profilePhoto,
        strikes: strikes,
        banned: isBanned, // Use the checked/updated banned status
        hold: user.hold || false,
        holdReason: user.holdReason,
        holdUntil: user.holdUntil,
        imageCount,
        settings: user.settings,
        subscription: user.subscription,
        createdAt: user.createdAt,
      },
    });
  } catch (error: any) {
    console.error('Error fetching current user:', error);
    return res.status(500).json({ 
      error: 'Failed to fetch user',
      details: error.message 
    });
  }
});

/**
 * Update current user profile (authenticated user)
 * PUT /api/users/me
 */
router.put('/me', verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    const firebaseUid = (req as AuthenticatedRequest).user?.uid;
    const identity = (req as AuthenticatedRequest).user;
    const firebaseEmail = identity?.email_verified === true ? identity.email : undefined;
    
    if (!firebaseUid) {
      return res.status(401).json({ 
        error: 'Unauthorized' 
      });
    }

    const { name, avatar, profilePhoto, settings, subscription } = req.body;

    // First, try to find user by firebaseUid (most reliable)
    let user = await User.findOne({ firebaseUid });
    
    // If not found by firebaseUid, try to find by email (to handle legacy users)
    if (!user && firebaseEmail) {
      // If multiple users exist with same email, prefer the one with firebaseUid
      const usersWithEmail = await User.find({ email: firebaseEmail, firebaseUid: { $in: [firebaseUid, null] } });
      
      if (usersWithEmail.length > 0) {
        // Prefer user with matching firebaseUid, or first one without firebaseUid
        user = usersWithEmail.find(u => u.firebaseUid === firebaseUid) || 
               usersWithEmail.find(u => !u.firebaseUid) || 
               usersWithEmail[0];
        
        // If found by email but doesn't have firebaseUid, link it (if no other user has this firebaseUid)
        if (user && !user.firebaseUid) {
          const existingUserWithUid = await User.findOne({ firebaseUid });
          if (!existingUserWithUid) {
            try {
              console.log(`🔄 Linking existing user ${user._id} (email: ${user.email}) to Firebase UID: ${firebaseUid}`);
              user.firebaseUid = firebaseUid;
              await user.save();
            } catch (linkError: any) {
              // If linking fails (e.g., duplicate firebaseUid), log and continue with existing user
              console.error('⚠️ Failed to link firebaseUid:', linkError.message);
              // Try to find user by firebaseUid again in case it was created elsewhere
              user = await User.findOne({ firebaseUid });
            }
          }
        }
      }
    }
    
    if (!user) {
      // Create new user if doesn't exist
      try {
        user = await User.create({
          firebaseUid,
          email: firebaseEmail || undefined,
          name: name || undefined,
          avatar: avatar || undefined,
          profilePhoto: profilePhoto || avatar || undefined,
        });
        console.log(`✅ New user created with Firebase UID: ${firebaseUid}, email: ${firebaseEmail}`);
      } catch (createError: any) {
        // If creation fails due to duplicate email, try to find existing user
        if (createError.code === 11000 && createError.keyPattern?.email) {
          console.log('⚠️ User creation failed due to duplicate email, trying to find existing user...');
          user = await User.findOne({ firebaseUid });
        }
        if (!user) {
          throw createError;
        }
      }
    } else {
      // Update existing user
      // Update email if not set but available from Firebase (only if no duplicate)
      if (firebaseEmail && !user.email) {
        try {
          // Check if another user already has this email
          const existingUserWithEmail = await User.findOne({ 
            email: firebaseEmail,
            _id: { $ne: user._id } // Exclude current user
          });
          
          if (!existingUserWithEmail) {
            user.email = firebaseEmail;
          } else {
            console.log(`⚠️ Email ${firebaseEmail} already exists for another user, skipping email update`);
          }
        } catch (emailError: any) {
          console.error('⚠️ Failed to update user email:', emailError.message);
        }
      }
      
      // Update name if provided
      if (name !== undefined) {
        user.name = name;
      }
      
      // Update avatar if provided
      if (avatar !== undefined) {
        user.avatar = avatar;
        // Also update profilePhoto if avatar is provided and profilePhoto is not explicitly set
        if (profilePhoto === undefined) {
          user.profilePhoto = avatar;
        }
      }
      
      // Update profilePhoto if explicitly provided
      if (profilePhoto !== undefined) {
        user.profilePhoto = profilePhoto;
      }
      
      // Update settings if provided
      if (settings !== undefined) {
        if (!user.settings) {
          user.settings = {};
        }
        if (settings.theme !== undefined) user.settings.theme = settings.theme;
        if (settings.colorScheme !== undefined) user.settings.colorScheme = settings.colorScheme;
        if (settings.language !== undefined) user.settings.language = settings.language;
        if (settings.notifications !== undefined) user.settings.notifications = settings.notifications;
      }
      
      // Update subscription if provided
      if (subscription !== undefined) {
        if (!user.subscription) {
          user.subscription = {
            planId: 'free',
            planType: 'free',
            isSubscribed: false,
            dailyGenerations: 0,
          };
        }
        if (subscription.planId !== undefined) user.subscription.planId = subscription.planId;
        if (subscription.planType !== undefined) user.subscription.planType = subscription.planType;
        if (subscription.isSubscribed !== undefined) user.subscription.isSubscribed = subscription.isSubscribed;
        if (subscription.subscriptionExpiry !== undefined) user.subscription.subscriptionExpiry = subscription.subscriptionExpiry ? new Date(subscription.subscriptionExpiry) : undefined;
        if (subscription.subscriptionSource !== undefined) user.subscription.subscriptionSource = subscription.subscriptionSource;
        if (subscription.appStoreTransactionId !== undefined) user.subscription.appStoreTransactionId = subscription.appStoreTransactionId;
        if (subscription.dailyGenerations !== undefined) user.subscription.dailyGenerations = subscription.dailyGenerations;
        if (subscription.platinumMonthlyResetDate !== undefined) user.subscription.platinumMonthlyResetDate = subscription.platinumMonthlyResetDate ? new Date(subscription.platinumMonthlyResetDate) : undefined;
      }
      
      try {
        await user.save();
        console.log(`✅ User profile updated: ${user._id}, firebaseUid: ${firebaseUid}, email: ${user.email}`);
      } catch (saveError: any) {
        // If save fails due to duplicate, log and return current user data
        if (saveError.code === 11000) {
          console.error('⚠️ Failed to save user profile due to duplicate key:', saveError.message);
          // Reload user from database to get current state
          user = await User.findOne({ firebaseUid }) || user;
        } else {
          throw saveError;
        }
      }
    }

    return res.json({
      success: true,
      data: {
        id: user._id.toString(),
        firebaseUid: user.firebaseUid,
        email: user.email,
        phone: user.phone,
        name: user.name,
        avatar: user.avatar,
        profilePhoto: user.profilePhoto,
        settings: user.settings,
        subscription: user.subscription,
      },
    });
  } catch (error: any) {
    console.error('Error updating user profile:', error);
    return res.status(500).json({ 
      error: 'Failed to update user profile',
      details: error.message 
    });
  }
});

/**
 * Get user profile
 * GET /api/users/:userId
 */
router.get('/:userId', verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;

    const uid = (req as AuthenticatedRequest).user?.uid;
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });
    const user = await User.findOne({ _id: userId, firebaseUid: uid });
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }

    // Count generated images for this user
    // userId from params could be Firebase UID or MongoDB ObjectId - check both
    const { GeneratedImage } = await import('../models');
    // Try to find user to determine what userId represents
    let userForCount = await User.findById(userId);
    if (!userForCount) {
      userForCount = await User.findOne({ firebaseUid: userId });
    }
    const userIds = [userId];
    if (userForCount && userForCount.firebaseUid) {
      userIds.push(userForCount.firebaseUid);
      userIds.push(userForCount._id.toString());
    }
    const imageCount = await GeneratedImage.countDocuments({ userId: { $in: userIds } });

    return res.json({
      success: true,
      data: {
        id: user._id.toString(),
        email: user.email,
        phone: user.phone,
        name: user.name,
        avatar: user.avatar,
        profilePhoto: user.profilePhoto,
        imageCount,
        createdAt: user.createdAt,
      },
    });
  } catch (error: any) {
    console.error('Error fetching user:', error);
    return res.status(500).json({ 
      error: 'Failed to fetch user',
      details: error.message 
    });
  }
});

export default router;

