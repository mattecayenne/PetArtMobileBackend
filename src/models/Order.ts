import mongoose, { Document, Schema } from 'mongoose';

export enum OrderStatus {
  PENDING = 'PENDING',
  SUBMITTED = 'SUBMITTED',
  PROCESSING = 'PROCESSING',
  SHIPPED = 'SHIPPED',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

export interface IOrder extends Document {
  _id: string;
  printifyOrderId?: string;
  userId?: string;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  
  // Shipping Address
  shippingLine1: string;
  shippingLine2?: string;
  shippingCity: string;
  shippingState: string;
  shippingPostalCode: string;
  shippingCountry: string;
  
  // Order Details
  productId?: string;
  variantId?: number;
  quantity: number;
  price: number;
  quality: string; // "High Quality" or "Exceptional Quality"
  size: string; // Canvas size like "16x20"
  imageUrl: string; // AI-generated image URL
  
  // Status Tracking
  status: OrderStatus;
  trackingNumber?: string;
  trackingUrl?: string;
  
  // Payment
  stripePaymentIntentId?: string;
  paymentStatus: PaymentStatus;
  
  // Timestamps
  createdAt: Date;
  updatedAt: Date;
  shippedAt?: Date;
  deliveredAt?: Date;
}

const OrderSchema = new Schema<IOrder>(
  {
    _id: {
      type: String,
      required: false, // Mongoose will auto-generate if not provided
    },
    printifyOrderId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    userId: {
      type: String,
      index: true,
    },
    customerEmail: {
      type: String,
      required: true,
    },
    customerName: {
      type: String,
      required: true,
    },
    customerPhone: String,
    
    // Shipping Address
    shippingLine1: {
      type: String,
      required: true,
    },
    shippingLine2: String,
    shippingCity: {
      type: String,
      required: true,
    },
    shippingState: {
      type: String,
      required: true,
    },
    shippingPostalCode: {
      type: String,
      required: true,
    },
    shippingCountry: {
      type: String,
      required: true,
    },
    
    // Order Details
    productId: String,
    variantId: Number,
    quantity: {
      type: Number,
      required: true,
      default: 1,
    },
    price: {
      type: Number,
      required: true,
    },
    quality: {
      type: String,
      required: true,
    },
    size: {
      type: String,
      required: true,
    },
    imageUrl: {
      type: String,
      required: true,
    },
    
    // Status Tracking
    status: {
      type: String,
      enum: Object.values(OrderStatus),
      default: OrderStatus.PENDING,
    },
    trackingNumber: String,
    trackingUrl: String,
    
    // Payment
    stripePaymentIntentId: String,
    paymentStatus: {
      type: String,
      enum: Object.values(PaymentStatus),
      default: PaymentStatus.PENDING,
    },
    
    // Timestamps
    shippedAt: Date,
    deliveredAt: Date,
  },
  {
    timestamps: true,
  }
);

// Compound index for efficient queries
OrderSchema.index({ userId: 1, createdAt: -1 });

export const Order = mongoose.model<IOrder>('Order', OrderSchema);

