import mongoose, { Document, Schema } from 'mongoose';

export interface INotification extends Document {
  _id: string;
  userId: string; // Firebase UID
  type: 'strike' | 'hold' | 'message' | 'ban' | 'unban' | 'hold_removed' | 'broadcast';
  headline: string;
  paragraphs: string[]; // Array of paragraph text
  read: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['strike', 'hold', 'message', 'ban', 'unban', 'hold_removed', 'broadcast'],
      required: true,
    },
    headline: {
      type: String,
      required: true,
    },
    paragraphs: [{
      type: String,
    }],
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>('Notification', NotificationSchema);

