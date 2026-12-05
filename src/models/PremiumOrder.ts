import mongoose, { Document, Schema } from 'mongoose';

export enum PremiumOrderType {
  MUSEUM_QUALITY = 'MUSEUM_QUALITY',
  OG = 'OG',
}

export enum PremiumOrderStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  IN_PRODUCTION = 'IN_PRODUCTION',
  SHIPPED = 'SHIPPED',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
}

export interface IPremiumOrder extends Document {
  // Order type
  orderType: PremiumOrderType;
  
  // Customer information
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  
  // Shipping address
  shippingLine1: string;
  shippingLine2?: string;
  shippingCity: string;
  shippingState?: string;
  shippingPostalCode: string;
  shippingCountry: string;
  
  // Order details
  imageUrl: string;
  prompt?: string;
  totalAmount: number;
  currency: string;
  
  // Payment
  stripePaymentIntentId?: string;
  paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  
  // Status tracking
  status: PremiumOrderStatus;
  
  // Tracking information
  trackingNumber?: string;
  trackingUrl?: string;
  trackingProvider?: string;
  
  // Admin management
  archived: boolean;
  adminNotes?: string;
  
  // Timestamps
  createdAt: Date;
  updatedAt: Date;
  shippedAt?: Date;
  deliveredAt?: Date;
}

const PremiumOrderSchema = new Schema<IPremiumOrder>(
  {
    orderType: {
      type: String,
      enum: Object.values(PremiumOrderType),
      required: true,
    },
    customerName: {
      type: String,
      required: true,
    },
    customerEmail: {
      type: String,
      required: true,
      index: true,
    },
    customerPhone: {
      type: String,
    },
    shippingLine1: {
      type: String,
      required: true,
    },
    shippingLine2: {
      type: String,
    },
    shippingCity: {
      type: String,
      required: true,
    },
    shippingState: {
      type: String,
    },
    shippingPostalCode: {
      type: String,
      required: true,
    },
    shippingCountry: {
      type: String,
      required: true,
      default: 'US',
    },
    imageUrl: {
      type: String,
      required: true,
    },
    prompt: {
      type: String,
    },
    totalAmount: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      required: true,
      default: 'usd',
    },
    stripePaymentIntentId: {
      type: String,
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED', 'REFUNDED'],
      default: 'PENDING',
    },
    status: {
      type: String,
      enum: Object.values(PremiumOrderStatus),
      default: PremiumOrderStatus.PENDING,
      index: true,
    },
    trackingNumber: {
      type: String,
    },
    trackingUrl: {
      type: String,
    },
    trackingProvider: {
      type: String,
    },
    archived: {
      type: Boolean,
      default: false,
      index: true,
    },
    adminNotes: {
      type: String,
    },
    shippedAt: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

export const PremiumOrder = mongoose.model<IPremiumOrder>('PremiumOrder', PremiumOrderSchema);

