import mongoose, { Document, Schema } from 'mongoose';

export interface IUser extends Document {
  _id: string;
  email?: string;
  phone?: string;
  name?: string;
  avatar?: string;
  profilePhoto?: string;
  firebaseUid?: string; // Firebase UID for authentication
  isAdmin: boolean; // If true, user has admin privileges
  strikes: number; // Number of strikes (3 = ban)
  banned: boolean; // If true, user is banned
  bannedAt?: Date;
  bannedBy?: string; // Admin user ID who banned
  bannedIp?: string; // IP address that was banned
  bannedDeviceId?: string; // Device ID that was banned
  hold: boolean; // If true, user cannot post to creators space
  holdReason?: string;
  holdUntil?: Date; // Optional: hold expires at this date
  artGenerationsCount: number; // Count of digital art generations
  lastIpAddress?: string; // Last known IP address
  deviceIds: string[]; // Array of device IDs used by this user
  settings?: {
    theme?: 'light' | 'dark';
    colorScheme?: string;
    language?: string;
    notifications?: boolean;
  };
  subscription?: {
    planId: string;
    planType: string;
    isSubscribed: boolean;
    subscriptionExpiry?: Date;
    subscriptionSource?: 'admin' | 'appstore';
    appStoreTransactionId?: string;
    dailyGenerations: number;
    platinumMonthlyResetDate?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    phone: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    name: String,
    avatar: String,
    profilePhoto: String,
    firebaseUid: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    isAdmin: {
      type: Boolean,
      default: false,
      index: true,
    },
    strikes: {
      type: Number,
      default: 0,
    },
    banned: {
      type: Boolean,
      default: false,
      index: true,
    },
    bannedAt: Date,
    bannedBy: String,
    bannedIp: String,
    bannedDeviceId: String,
    hold: {
      type: Boolean,
      default: false,
    },
    holdReason: String,
    holdUntil: Date,
    artGenerationsCount: {
      type: Number,
      default: 0,
    },
    lastIpAddress: String,
    deviceIds: [{
      type: String,
    }],
    settings: {
      theme: {
        type: String,
        enum: ['light', 'dark'],
      },
      colorScheme: String,
      language: String,
      notifications: Boolean,
    },
    subscription: {
      planId: String,
      planType: String,
      isSubscribed: Boolean,
      subscriptionExpiry: Date,
      subscriptionSource: {
        type: String,
        enum: ['admin', 'appstore'],
      },
      appStoreTransactionId: String,
      dailyGenerations: {
        type: Number,
        default: 0,
      },
      platinumMonthlyResetDate: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
UserSchema.index({ firebaseUid: 1 });
UserSchema.index({ isAdmin: 1 });
UserSchema.index({ banned: 1 });
UserSchema.index({ hold: 1 });

export const User = mongoose.model<IUser>('User', UserSchema);

