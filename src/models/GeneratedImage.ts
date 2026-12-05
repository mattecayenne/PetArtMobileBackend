import mongoose, { Document, Schema } from 'mongoose';

export interface IGeneratedImage extends Document {
  _id: string;
  userId: string;
  imageUrl: string;
  prompt?: string;
  imageSize: string; // "1024x1024", "1024x1792", "1792x1024"
  createdAt: Date;
}

const GeneratedImageSchema = new Schema<IGeneratedImage>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    imageUrl: {
      type: String,
      required: true,
    },
    prompt: String,
    imageSize: {
      type: String,
      required: true,
      default: '1024x1024',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Compound index for efficient queries
GeneratedImageSchema.index({ userId: 1, createdAt: -1 });

export const GeneratedImage = mongoose.model<IGeneratedImage>('GeneratedImage', GeneratedImageSchema);

