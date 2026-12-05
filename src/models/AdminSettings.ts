import mongoose, { Document, Schema } from 'mongoose';

export interface IAdminSettings extends Document {
  _id: mongoose.Types.ObjectId;
  type: 'pricing' | 'styles' | 'exclusiveStyles' | 'categories';
  data: any; // Flexible data structure for different settings types
  updatedAt: Date;
  updatedBy?: string; // Firebase UID of admin who last updated
}

const AdminSettingsSchema = new Schema<IAdminSettings>(
  {
    type: {
      type: String,
      required: true,
      enum: ['pricing', 'styles', 'exclusiveStyles', 'categories'],
      unique: true,
    },
    data: {
      type: Schema.Types.Mixed,
      required: true,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
    updatedBy: {
      type: String,
      required: false,
    },
  },
  {
    timestamps: true,
  }
);

// Index for faster lookups
AdminSettingsSchema.index({ type: 1 });

export const AdminSettings = mongoose.model<IAdminSettings>('AdminSettings', AdminSettingsSchema);

