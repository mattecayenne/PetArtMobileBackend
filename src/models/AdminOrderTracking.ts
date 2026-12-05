import mongoose, { Document, Schema } from 'mongoose';

export enum AdminOrderStatus {
  PROCESSING = 'processing',
  IN_PRODUCTION = 'in_production',
  SHIPPED = 'shipped',
  DELIVERED = 'delivered',
}

export enum ShippingCarrier {
  FEDEX = 'fedex',
  USPS = 'usps',
  UPS = 'ups',
  DHL = 'dhl',
  OTHER = 'other',
}

export interface IAdminOrderTracking extends Document {
  _id: string;
  userId: string; // Firebase UID
  status: AdminOrderStatus;
  trackingUrl?: string; // Required when status is 'shipped'
  carrier?: ShippingCarrier; // Required when status is 'shipped'
  imageUrl?: string; // Optional image for the order
  description?: string; // Optional description/notes
  createdBy: string; // Admin Firebase UID who created this
  createdAt: Date;
  updatedAt: Date;
  shippedAt?: Date;
  deliveredAt?: Date;
}

const AdminOrderTrackingSchema = new Schema<IAdminOrderTracking>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(AdminOrderStatus),
      default: AdminOrderStatus.PROCESSING,
      required: true,
    },
    trackingUrl: {
      type: String,
      required: function(this: IAdminOrderTracking) {
        return this.status === AdminOrderStatus.SHIPPED;
      },
    },
    carrier: {
      type: String,
      enum: Object.values(ShippingCarrier),
      required: function(this: IAdminOrderTracking) {
        return this.status === AdminOrderStatus.SHIPPED;
      },
    },
    imageUrl: String,
    description: String,
    createdBy: {
      type: String,
      required: true,
    },
    shippedAt: Date,
    deliveredAt: Date,
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
AdminOrderTrackingSchema.index({ userId: 1, createdAt: -1 });
AdminOrderTrackingSchema.index({ status: 1 });

export const AdminOrderTracking = mongoose.model<IAdminOrderTracking>('AdminOrderTracking', AdminOrderTrackingSchema);

