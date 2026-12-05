import mongoose, { Document, Schema } from 'mongoose';

export interface IWebhookEvent extends Document {
  _id: string;
  printifyId: string;
  eventType: string; // order:fulfilled, order:failed, etc.
  payload: any; // Store webhook payload as JSON
  processed: boolean;
  createdAt: Date;
  processedAt?: Date;
}

const WebhookEventSchema = new Schema<IWebhookEvent>(
  {
    printifyId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    eventType: {
      type: String,
      required: true,
    },
    payload: {
      type: Schema.Types.Mixed,
      required: true,
    },
    processed: {
      type: Boolean,
      default: false,
    },
    processedAt: Date,
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

export const WebhookEvent = mongoose.model<IWebhookEvent>('WebhookEvent', WebhookEventSchema);

