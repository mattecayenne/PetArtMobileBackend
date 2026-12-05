import axios, { AxiosInstance, AxiosResponse } from 'axios';

/**
 * Printify API Service
 * Handles all interactions with Printify API including image uploads,
 * product creation, and order management
 */

export interface PrintifyImageUpload {
  id: string;
  file_name: string;
  height: number;
  width: number;
  size: number;
  mime_type: string;
  preview_url: string;
  upload_time: string;
}

export interface PrintifyBlueprint {
  id: number;
  title: string;
  brand: string;
  model: string;
  images: Array<{
    id: number;
    name: string;
    type: string;
    url: string;
    position: string;
  }>;
}

export interface PrintifyPrintProvider {
  id: number;
  title: string;
  location: string;
}

export interface PrintifyVariant {
  id: number;
  sku: string;
  cost: number;
  price: number;
  title: string;
  grams: number;
  is_enabled: boolean;
  is_default: boolean;
  is_available: boolean;
  options: number[];
}

export interface PrintifyProduct {
  id: string;
  title: string;
  description: string;
  tags: string[];
  options: Array<{
    name: string;
    type: string;
    values: string[];
  }>;
  variants: PrintifyVariant[];
  images: Array<{
    src: string;
    variant_ids: number[];
    position: string;
    is_default: boolean;
  }>;
}

export interface PrintifyOrder {
  id: string;
  external_id: string;
  line_items: Array<{
    product_id: string;
    variant_id: number;
    quantity: number;
  }>;
  shipping_method: number;
  send_shipping_notification: boolean;
  address_to: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    country: string;
    region: string;
    city: string;
    address1: string;
    address2?: string;
    zip: string;
  };
}

export interface PrintifyOrderResponse {
  id: string;
  external_id: string;
  status: string;
  shipping_method: number;
  created_at: string;
  updated_at: string;
  line_items: Array<{
    id: string;
    product_id: string;
    variant_id: number;
    quantity: number;
    price: number;
  }>;
  shipping_address: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    country: string;
    region: string;
    city: string;
    address1: string;
    address2?: string;
    zip: string;
  };
  tracking: {
    number: string;
    url: string;
  } | null;
}

export class PrintifyService {
  private api: AxiosInstance;
  private shopId: string;

  constructor(apiKey: string, shopId: string) {
    this.shopId = shopId;
    this.api = axios.create({
      baseURL: process.env.PRINTIFY_BASE_URL || 'https://api.printify.com/v1',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'PetArtApp/1.0'
      },
      timeout: 30000
    });
  }

  /**
   * Upload image to Printify
   * @param imageBuffer - Image file buffer
   * @param fileName - Original filename
   * @returns Uploaded image details
   */
  async uploadImage(imageBuffer: Buffer, fileName: string): Promise<PrintifyImageUpload> {
    try {
      const formData = new FormData();
      const blob = new Blob([imageBuffer]);
      formData.append('file', blob, fileName);

      const response: AxiosResponse<PrintifyImageUpload> = await this.api.post(
        '/uploads/images.json',
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        }
      );

      return response.data;
    } catch (error) {
      console.error('Printify image upload error:', error);
      throw new Error(`Failed to upload image to Printify: ${error}`);
    }
  }

  /**
   * Upload image to Printify from URL
   * @param imageUrl - URL of the image to upload
   * @param fileName - Original filename
   * @returns Uploaded image details
   */
  async uploadImageFromUrl(imageUrl: string, fileName: string): Promise<PrintifyImageUpload> {
    try {
      const response: AxiosResponse<PrintifyImageUpload> = await this.api.post(
        '/uploads/images.json',
        {
          file_name: fileName,
          url: imageUrl
        }
      );

      console.log('✅ Image uploaded from URL:', response.data.id);
      return response.data;
    } catch (error: any) {
      console.error('Printify image upload from URL error:', error);
      console.error('Response:', error.response?.data);
      throw new Error(`Failed to upload image from URL to Printify: ${error.message}`);
    }
  }

  /**
   * Upload image from buffer (base64 encoded)
   * @param imageBuffer - Image buffer
   * @param fileName - Name for the uploaded file
   * @returns Upload response with image ID
   */
  async uploadImageFromBuffer(imageBuffer: Buffer, fileName: string): Promise<PrintifyImageUpload> {
    try {
      // Convert buffer to base64
      const base64Image = imageBuffer.toString('base64');
      const mimeType = 'image/png'; // Assuming PNG format
      const dataUri = `data:${mimeType};base64,${base64Image}`;

      console.log('📤 Uploading image from buffer...');
      console.log(`📦 Buffer size: ${(imageBuffer.length / 1024).toFixed(2)} KB`);
      
      const response: AxiosResponse<PrintifyImageUpload> = await this.api.post(
        '/uploads/images.json',
        {
          file_name: fileName,
          contents: base64Image
        }
      );

      console.log('✅ Image uploaded from buffer:', response.data.id);
      return response.data;
    } catch (error: any) {
      console.error('Printify image upload from buffer error:', error);
      console.error('Response:', error.response?.data);
      throw new Error(`Failed to upload image from buffer to Printify: ${error.message}`);
    }
  }

  /**
   * Create a product from a catalog blueprint with custom image
   * @param productData - Product creation data
   * @returns Created product details
   */
  async createProductFromBlueprint(productData: {
    title: string;
    description: string;
    blueprintId: number;
    printProviderId: number;
    variantIds: number[];
    printAreas: {
      front?: string; // Image ID from Printify upload
      back?: string;
    };
  }): Promise<PrintifyProduct> {
    try {
      const productPayload = {
        title: productData.title,
        description: productData.description,
        blueprint_id: productData.blueprintId,
        print_provider_id: productData.printProviderId,
        variants: productData.variantIds.map(id => ({
          id,
          price: 5000, // $50.00 in cents (will be overridden by Printify's base cost + markup)
          is_enabled: true
        })),
        print_areas: [
          {
            variant_ids: productData.variantIds,
            placeholders: [
              {
                position: 'front',
                images: [
                  {
                    id: productData.printAreas.front,
                    x: 0.5,
                    y: 0.5,
                    scale: 1,
                    angle: 0
                  }
                ]
              }
            ]
          }
        ]
      };

      console.log('Creating product with payload:', JSON.stringify(productPayload, null, 2));

      const response: AxiosResponse<PrintifyProduct> = await this.api.post(
        `/shops/${this.shopId}/products.json`,
        productPayload
      );

      console.log('✅ Product created from blueprint:', response.data.id);
      return response.data;
    } catch (error: any) {
      console.error('Printify create product from blueprint error:', error);
      console.error('Response:', error.response?.data);
      throw new Error(`Failed to create product from blueprint: ${error.message}`);
    }
  }

  /**
   * Get available blueprints for canvas printing
   * @returns Array of canvas blueprints
   */
  async getCanvasBlueprints(): Promise<PrintifyBlueprint[]> {
    try {
      const response: AxiosResponse<PrintifyBlueprint[]> = await this.api.get('/catalog/blueprints.json');
      
      // Filter for canvas-related blueprints
      const canvasBlueprints = response.data.filter(blueprint => 
        blueprint.title.toLowerCase().includes('canvas') ||
        blueprint.brand.toLowerCase().includes('canvas')
      );

      return canvasBlueprints;
    } catch (error) {
      console.error('Printify get blueprints error:', error);
      throw new Error(`Failed to fetch blueprints: ${error}`);
    }
  }

  /**
   * Get print providers for a specific blueprint
   * @param blueprintId - Blueprint ID
   * @returns Array of print providers
   */
  async getPrintProviders(blueprintId: number): Promise<PrintifyPrintProvider[]> {
    try {
      const response: AxiosResponse<PrintifyPrintProvider[]> = await this.api.get(
        `/catalog/blueprints/${blueprintId}/print_providers.json`
      );
      return response.data;
    } catch (error) {
      console.error('Printify get print providers error:', error);
      throw new Error(`Failed to fetch print providers: ${error}`);
    }
  }

  /**
   * Get variants for a specific blueprint and print provider
   * @param blueprintId - Blueprint ID
   * @param printProviderId - Print Provider ID
   * @returns Array of variants
   */
  async getVariants(blueprintId: number, printProviderId: number): Promise<PrintifyVariant[]> {
    try {
      const response: AxiosResponse<PrintifyVariant[]> = await this.api.get(
        `/catalog/blueprints/${blueprintId}/print_providers/${printProviderId}/variants.json`
      );
      return response.data;
    } catch (error) {
      console.error('Printify get variants error:', error);
      throw new Error(`Failed to fetch variants: ${error}`);
    }
  }

  /**
   * Create a custom product in Printify
   * @param productData - Product creation data
   * @returns Created product details
   */
  async createProduct(productData: {
    title: string;
    description: string;
    blueprintId: number;
    printProviderId: number;
    imageUrl: string;
    variants: PrintifyVariant[];
  }): Promise<PrintifyProduct> {
    try {
      const productPayload = {
        title: productData.title,
        description: productData.description,
        blueprint_id: productData.blueprintId,
        print_provider_id: productData.printProviderId,
        variants: productData.variants.map(variant => ({
          id: variant.id,
          price: variant.price,
          is_enabled: variant.is_enabled
        })),
        images: [{
          src: productData.imageUrl,
          variant_ids: productData.variants.map(v => v.id),
          position: 'front',
          is_default: true
        }]
      };

      const response: AxiosResponse<PrintifyProduct> = await this.api.post(
        `/shops/${this.shopId}/products.json`,
        productPayload
      );

      return response.data;
    } catch (error) {
      console.error('Printify create product error:', error);
      throw new Error(`Failed to create product: ${error}`);
    }
  }

  /**
   * Create an order in Printify
   * @param orderData - Order creation data
   * @returns Created order details
   */
  async createOrder(orderData: {
    externalId: string;
    productId: string; // Printify uses string IDs
    variantId: number;
    quantity: number;
    customerInfo: {
      firstName: string;
      lastName: string;
      email: string;
      phone: string;
      address: {
        line1: string;
        line2?: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
      };
    };
  }): Promise<PrintifyOrderResponse> {
    try {
      const orderPayload: any = {
        external_id: orderData.externalId,
        line_items: [{
          product_id: orderData.productId,
          variant_id: orderData.variantId,
          quantity: orderData.quantity
        }],
        shipping_method: 1, // Standard shipping
        send_shipping_notification: true,
        address_to: {
          first_name: orderData.customerInfo.firstName,
          last_name: orderData.customerInfo.lastName,
          email: orderData.customerInfo.email,
          phone: orderData.customerInfo.phone,
          country: orderData.customerInfo.address.country,
          region: orderData.customerInfo.address.state,
          city: orderData.customerInfo.address.city,
          address1: orderData.customerInfo.address.line1,
          address2: orderData.customerInfo.address.line2,
          zip: orderData.customerInfo.address.postalCode
        }
      };

      const response: AxiosResponse<PrintifyOrderResponse> = await this.api.post(
        `/shops/${this.shopId}/orders.json`,
        orderPayload
      );

      return response.data;
    } catch (error: any) {
      console.error('❌ Printify create order error:', error);
      if (error.response) {
        console.error('❌ Response status:', error.response.status);
        console.error('❌ Response headers:', JSON.stringify(error.response.headers, null, 2));
        console.error('❌ Response data:', JSON.stringify(error.response.data, null, 2));
        console.error('❌ Request URL:', error.response.config?.url);
        console.error('❌ Request method:', error.response.config?.method);
      }
      throw new Error(`Failed to create order: ${error}`);
    }
  }

  /**
   * Get order details by Printify order ID
   * @param orderId - Printify order ID
   * @returns Order details
   */
  async getOrder(orderId: string): Promise<PrintifyOrderResponse> {
    try {
      const response: AxiosResponse<PrintifyOrderResponse> = await this.api.get(
        `/shops/${this.shopId}/orders/${orderId}.json`
      );
      return response.data;
    } catch (error) {
      console.error('Printify get order error:', error);
      throw new Error(`Failed to fetch order: ${error}`);
    }
  }

  /**
   * Publish a product to the Printify shop
   * @param productId - Product ID to publish
   * @returns Success status
   */
  async publishProduct(productId: string): Promise<boolean> {
    try {
      await this.api.post(`/shops/${this.shopId}/products/${productId}/publish.json`);
      return true;
    } catch (error) {
      console.error('Printify publish product error:', error);
      throw new Error(`Failed to publish product: ${error}`);
    }
  }

  /**
   * Get all products from the shop
   * @param limit - Number of products to fetch
   * @returns Array of products
   */
  async getProducts(limit: number = 100): Promise<PrintifyProduct[]> {
    try {
      const response = await this.api.get(
        `/shops/${this.shopId}/products.json?limit=${limit}`
      );
      return response.data.data || response.data || [];
    } catch (error) {
      console.error('Printify get products error:', error);
      throw new Error(`Failed to fetch products: ${error}`);
    }
  }

  /**
   * Cancel an order in Printify
   * @param orderId - Printify order ID
   * @returns Success status
   */
  async cancelOrder(orderId: string): Promise<boolean> {
    try {
      await this.api.post(`/shops/${this.shopId}/orders/${orderId}/cancel.json`);
      return true;
    } catch (error) {
      console.error('Printify cancel order error:', error);
      throw new Error(`Failed to cancel order: ${error}`);
    }
  }

  /**
   * Send shipping notification for an order
   * @param orderId - Printify order ID
   * @param trackingNumber - Tracking number
   * @param trackingUrl - Tracking URL
   * @returns Success status
   */
  async sendShippingNotification(
    orderId: string, 
    trackingNumber: string, 
    trackingUrl: string
  ): Promise<boolean> {
    try {
      await this.api.post(`/shops/${this.shopId}/orders/${orderId}/send_shipping_notification.json`, {
        tracking_number: trackingNumber,
        tracking_url: trackingUrl
      });
      return true;
    } catch (error) {
      console.error('Printify send shipping notification error:', error);
      throw new Error(`Failed to send shipping notification: ${error}`);
    }
  }
}

// Export singleton instance
export const printifyService = new PrintifyService(
  process.env.PRINTIFY_API_KEY || '',
  process.env.PRINTIFY_SHOP_ID || ''
);
