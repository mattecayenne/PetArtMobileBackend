import mongoose, { Document, Schema } from 'mongoose';

export interface IArtPost extends Document {
  _id: string;
  userId: string; // Firebase UID
  imageId: string; // Reference to GeneratedImage
  imageUrl: string;
  styleId?: string;
  styleName?: string;
  description: string;
  likes: number;
  likedBy: string[]; // Array of user IDs who liked this post
  reports: number;
  reportedBy: string[]; // Array of user IDs who reported this post
  isActive: boolean; // If false, post is hidden (removed by admin)
  createdAt: Date;
  updatedAt: Date;
}

const ArtPostSchema = new Schema<IArtPost>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    imageId: {
      type: String,
      required: true,
      index: true,
    },
    imageUrl: {
      type: String,
      required: true,
    },
    styleId: {
      type: String,
      index: true,
    },
    styleName: {
      type: String,
    },
    description: {
      type: String,
      required: true,
      maxlength: 500,
    },
    likes: {
      type: Number,
      default: 0,
    },
    likedBy: [{
      type: String,
    }],
    reports: {
      type: Number,
      default: 0,
    },
    reportedBy: [{
      type: String,
    }],
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
ArtPostSchema.index({ userId: 1, createdAt: -1 });
ArtPostSchema.index({ isActive: 1, createdAt: -1 });
ArtPostSchema.index({ reports: -1 });

export const ArtPost = mongoose.model<IArtPost>('ArtPost', ArtPostSchema);

