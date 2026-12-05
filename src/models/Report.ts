import mongoose, { Document, Schema } from 'mongoose';

export interface IReport extends Document {
  _id: string;
  artPostId: string; // Reference to ArtPost
  reportedBy: string; // Firebase UID of user who reported
  reason?: string;
  status: 'pending' | 'resolved' | 'dismissed';
  resolvedBy?: string; // Admin user ID
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ReportSchema = new Schema<IReport>(
  {
    artPostId: {
      type: String,
      required: true,
      index: true,
    },
    reportedBy: {
      type: String,
      required: true,
      index: true,
    },
    reason: {
      type: String,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ['pending', 'resolved', 'dismissed'],
      default: 'pending',
      index: true,
    },
    resolvedBy: {
      type: String,
    },
    resolvedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
ReportSchema.index({ artPostId: 1, status: 1 });
ReportSchema.index({ reportedBy: 1 });

export const Report = mongoose.model<IReport>('Report', ReportSchema);

