import mongoose, { Document, Schema } from 'mongoose';

export interface IProduct extends Document {
  _id: string;
  printifyId: string;
  title: string;
  description?: string;
  imageUrl: string;
  blueprintId: number;
  printProviderId: number;
  variants: any; // Store Printify variant data as JSON
  createdAt: Date;
  updatedAt: Date;
}

const ProductSchema = new Schema<IProduct>(
  {
    printifyId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
    },
    description: String,
    imageUrl: {
      type: String,
      required: true,
    },
    blueprintId: {
      type: Number,
      required: true,
    },
    printProviderId: {
      type: Number,
      required: true,
    },
    variants: {
      type: Schema.Types.Mixed,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

export const Product = mongoose.model<IProduct>('Product', ProductSchema);

