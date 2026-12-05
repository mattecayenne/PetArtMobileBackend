/**
 * GPT-Image 1 Service
 * Handles image generation using GPT-Image 1
 * - With image input → /v1/images/edits (image→image, identity-preserving)
 * - Without image → /v1/images/generations (text→image)
 */

import axios, { AxiosResponse } from 'axios';
import FormData from 'form-data';
import fs from 'fs';

export interface GPTImageRequest {
  prompt: string;
  referencedImage?: string; // Base64-encoded image or data URI
  referencedImagePath?: string; // Local file path
  style?: 'cartoon' | 'fantasy' | 'realistic' | 'anime' | 'oil painting' | 'digital art';
  size?: '1024x1024' | '1536x1024' | '1024x1536' | 'auto';
  background?: 'transparent' | 'opaque' | 'auto';
  quality?: 'high' | 'medium' | 'low' | 'auto';
  outputFormat?: 'png' | 'jpeg' | 'webp';
}

export interface GPTImageResponse {
  success: boolean;
  imageUrl?: string; // Will be a data URI with base64
  error?: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

class GPTImageService {
  private baseURL: string;

  constructor() {
    this.baseURL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  }

  /**
   * Get API key dynamically from environment (reads fresh each time)
   */
  private getApiKey(): string {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    
    // Log if API key is missing (for debugging)
    if (!apiKey) {
      console.error('⚠️ OpenAI API key not found in environment variables');
    }
    
    return apiKey;
  }

  /**
   * Convert local file path to base64 data URI
   */
  private async filePathToBase64(filePath: string): Promise<string> {
    const buffer = fs.readFileSync(filePath);
    const base64 = buffer.toString('base64');
    // Determine content type from file extension
    const ext = filePath.split('.').pop()?.toLowerCase();
    const contentType = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
    return `data:${contentType};base64,${base64}`;
  }

  /**
   * Normalize referenced image to base64 data URI format
   */
  private async normalizeReferencedImage(referencedImage?: string, referencedImagePath?: string): Promise<string | undefined> {
    if (referencedImagePath) {
      // Local file path
      return await this.filePathToBase64(referencedImagePath);
    } else if (referencedImage) {
      // Decode a client-supplied image
      if (referencedImage.startsWith('data:')) {
        // Already data URI
        return referencedImage;
      } else if (!/^[A-Za-z0-9+/]+={0,2}$/.test(referencedImage)) {
        throw new Error('Reference images must be uploaded or provided as base64');
      } else {
        // Assume it's base64 without data URI prefix
        return `data:image/png;base64,${referencedImage}`;
      }
    }
    return undefined;
  }

  /**
   * Convert data URI to Blob for FormData
   */
  private dataUriToBlob(dataUri: string): { buffer: Buffer; filename: string; mime: string } {
    const [meta, b64] = dataUri.split(',');
    const mimeMatch = /data:(.*?);base64/.exec(meta);
    const mime = mimeMatch?.[1] || 'image/png';
    const ext = mime.split('/')[1] || 'png';
    const bin = Buffer.from(b64, 'base64');
    return { buffer: bin, filename: `upload.${ext}`, mime };
  }

  /**
   * Enhance prompt with style
   */
  private enhancePromptWithStyle(prompt: string, style?: string): string {
    if (!style) {
      return prompt;
    }

    const stylePrompts: Record<string, string> = {
      'cartoon': 'in a vibrant cartoon style with bold outlines and bright colors',
      'fantasy': 'in a magical fantasy style with ethereal lighting and mystical elements',
      'realistic': 'in a photorealistic style with detailed textures and natural lighting',
      'anime': 'in an anime/manga style with expressive eyes and dynamic poses',
      'oil painting': 'as a classic oil painting with rich brushstrokes and traditional artistic techniques',
      'digital art': 'as high-quality digital art with modern techniques and polished finish',
    };

    const stylePrompt = stylePrompts[style.toLowerCase()] || stylePrompts['digital art'];
    
    // Check if prompt already mentions the style
    if (prompt.toLowerCase().includes(style.toLowerCase())) {
      return prompt;
    }

    return `${prompt}, ${stylePrompt}`;
  }

  /**
   * Generate pet art using GPT-Image 1 API
   */
  async generatePetArt(request: GPTImageRequest): Promise<GPTImageResponse> {
    try {
      const { 
        prompt, 
        referencedImage, 
        referencedImagePath, 
        style, 
        size = '1024x1024',
        background = 'auto',
        quality = 'auto',
        outputFormat = 'png'
      } = request;

      // Normalize referenced image to base64 data URI
      let normalizedImage: string | undefined;
      if (referencedImage || referencedImagePath) {
        try {
          normalizedImage = await this.normalizeReferencedImage(referencedImage, referencedImagePath);
          console.log('✅ Referenced image normalized to base64 data URI');
          console.log('📸 Normalized image info:', {
            length: normalizedImage?.length,
            isDataUri: normalizedImage?.startsWith('data:'),
            prefix: normalizedImage?.substring(0, 50),
            hasImage: !!normalizedImage && normalizedImage.length > 50
          });
        } catch (error) {
          console.error('❌ Failed to normalize referenced image:', error);
          // Continue without referenced image if normalization fails
        }
      } else {
        console.log('⚠️ No referenced image provided');
      }

      let response: AxiosResponse | null = null;
      let endpoint: string;
      let finalPrompt: string;

      if (normalizedImage && normalizedImage.length > 50) {
        // Use /v1/images/edits endpoint for image-to-image generation
        console.log('🎨 Using GPT-Image 1 with image input (edits endpoint)');
        endpoint = `${this.baseURL}/images/edits`;
        
        let useEditsEndpoint = true;
        
        // Use the original prompt directly - no processing needed
        // The API understands simple prompts like "Husky", "cat", "dog", etc.
        finalPrompt = prompt.trim();
        
        console.log('📝 Using original prompt (no processing):', finalPrompt);
        
        const formData = new FormData();
        formData.append('model', 'gpt-image-1');
        formData.append('prompt', finalPrompt);
        formData.append('size', size);
        
        // Only append optional parameters if they have valid values
        if (background && background !== 'auto') {
          formData.append('background', background);
        }
        if (outputFormat && outputFormat !== 'png') {
          formData.append('output_format', outputFormat);
        }
        // Note: 'quality' parameter might not be supported for edits endpoint
        // Removed to avoid potential API errors

        // Convert data URI to blob and append to form data
        const { buffer, filename, mime } = this.dataUriToBlob(normalizedImage);
        
        console.log(`📸 Image details:`, {
          filename,
          mime,
          bufferSize: buffer.length,
          dataUriLength: normalizedImage.length,
          dataUriPrefix: normalizedImage.substring(0, 30)
        });
        
        // Validate image size (OpenAI has limits, typically 4MB for edits)
        const maxSize = 4 * 1024 * 1024; // 4MB
        if (buffer.length > maxSize) {
          console.error('❌ Image too large:', buffer.length, 'bytes. Max size:', maxSize);
          throw new Error(`Image is too large (${Math.round(buffer.length / 1024)}KB). Please use an image smaller than 4MB.`);
        }
        
        // Validate image format
        const validMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
        if (!validMimes.includes(mime.toLowerCase())) {
          console.error('❌ Invalid image format:', mime);
          throw new Error(`Invalid image format: ${mime}. Supported formats: PNG, JPEG, WEBP, GIF`);
        }
        
        // Ensure we have a valid filename with proper extension
        let finalFilename = filename || 'image.png';
        if (!finalFilename.match(/\.(png|jpg|jpeg|webp|gif)$/i)) {
          const ext = mime.split('/')[1] || 'png';
          finalFilename = `image.${ext}`;
        }
        
        formData.append('image', buffer, {
          filename: finalFilename,
          contentType: mime,
        });
        
        console.log(`📦 FormData prepared:`, {
          hasModel: true,
          hasPrompt: true,
          hasSize: true,
          hasImage: true,
          imageBufferSize: buffer.length,
          imageMimeType: mime,
          imageFilename: filename
        });

        console.log(`🚀 Calling GPT-Image 1 edits API: ${endpoint}`);
        console.log(`📝 Model: gpt-image-1, Size: ${size}, Background: ${background || 'auto'}, Format: ${outputFormat || 'png'}`);
        console.log(`📝 Final prompt (identity-preserving): "${finalPrompt}"`);
        console.log(`📝 Prompt length: ${finalPrompt.length} characters`);

        // Retry logic with exponential backoff for server errors
        const maxRetries = 2;
        let editsResponse: AxiosResponse | null = null;
        
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            if (attempt > 0) {
              const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000); // Exponential backoff, max 5s
              console.log(`🔄 Retry attempt ${attempt}/${maxRetries} after ${delay}ms delay...`);
              await new Promise(resolve => setTimeout(resolve, delay));
            }
            
            editsResponse = await axios.post(endpoint, formData, {
              headers: {
                'Authorization': `Bearer ${this.getApiKey()}`,
                ...formData.getHeaders(), // Important: let FormData set Content-Type with boundary
              },
              timeout: 180000, // 180 second timeout (3 minutes) - image edits can take longer
            });
            
            // Success - break out of retry loop
            response = editsResponse;
            break;
          } catch (axiosError: any) {
            if (axiosError.code === 'ECONNABORTED') {
              // Timeout - if it's the last attempt, fall back to text-to-image
              if (attempt === maxRetries) {
                console.warn('⚠️ Edits endpoint timed out after retries. Falling back to text-to-image generation...');
                useEditsEndpoint = false;
                break;
              } else {
                console.warn(`⚠️ Request timed out on attempt ${attempt + 1}, will retry...`);
                continue; // Retry
              }
            }
            
            if (axiosError.response) {
              const errorData = axiosError.response.data;
              const errorMessage = errorData.error?.message || errorData.error || 'OpenAI API error';
              
              // Check if it's a server error that we should retry
              const isServerError = axiosError.response.status >= 500 || 
                                   errorData.error?.type === 'server_error' ||
                                   errorMessage.includes('server had an error');
              
              if (isServerError && attempt < maxRetries) {
                console.warn(`⚠️ Server error on attempt ${attempt + 1}, will retry:`, errorMessage);
                continue; // Retry
              } else {
                // Either not a server error, or we've exhausted retries
                console.error('❌ OpenAI edits API Error Response:', errorData);
                
                // If it's a persistent server error, fall back to text-to-image
                if (isServerError && attempt === maxRetries) {
                  console.warn('⚠️ Edits endpoint failing with server errors. Falling back to text-to-image generation...');
                  // Break out and fall through to text-to-image generation
                  useEditsEndpoint = false;
                  break;
                }
                
                throw new Error(errorMessage);
              }
            }
            
            // Network or other errors - if last attempt, fall back to text-to-image
            if (attempt === maxRetries) {
              console.warn('⚠️ Network error on final attempt. Falling back to text-to-image generation...');
              useEditsEndpoint = false;
              break;
            }
            
            // Network errors on early attempts - retry
            console.warn(`⚠️ Network error on attempt ${attempt + 1}, will retry...`);
            continue;
          }
        }
        
        // If edits endpoint failed after retries, fall back to text-to-image
        if (!useEditsEndpoint || !editsResponse) {
          console.log('🔄 Falling back to text-to-image generation (enhanced prompt with image description)');
          endpoint = `${this.baseURL}/images/generations`;
          
          // Enhance the original prompt to include context about the uploaded image
          const enhancedPrompt = this.enhancePromptWithStyle(
            `${prompt} (based on the uploaded pet photo)`,
            style
          );
          
          const requestBody = {
            model: 'gpt-image-1',
            prompt: enhancedPrompt,
            n: 1,
            size,
          };
          
          finalPrompt = enhancedPrompt;
          
          console.log(`🚀 Calling GPT-Image 1 generations API (fallback): ${endpoint}`);
          console.log(`📝 Model: gpt-image-1, Size: ${size}`);
          console.log(`📝 Enhanced prompt (fallback): "${finalPrompt}"`);
          
          try {
            const fallbackResponse = await axios.post(endpoint, requestBody, {
              headers: {
                'Authorization': `Bearer ${this.getApiKey()}`,
                'Content-Type': 'application/json',
              },
              timeout: 120000, // 120 second timeout for text-to-image
            });
            response = fallbackResponse;
          } catch (axiosError: any) {
            if (axiosError.code === 'ECONNABORTED') {
              throw new Error('Request timed out. The gpt-image-1 model may not be available to your organization/region.');
            }
            if (axiosError.response) {
              const errorData = axiosError.response.data;
              console.error('❌ OpenAI API Error Response:', errorData);
              throw new Error(errorData.error?.message || errorData.error || 'OpenAI API error');
            }
            throw axiosError;
          }
        }
      } else {
        // Use /v1/images/generations endpoint for text-to-image generation
        // For text-only, enhance prompt with style and full descriptions
        console.log('🎨 Using GPT-Image 1 without image input (generations endpoint)');
        endpoint = `${this.baseURL}/images/generations`;
        
        // Enhance prompt with style for text-to-image
        const enhancedPrompt = this.enhancePromptWithStyle(prompt, style);
        
        const requestBody = {
          model: 'gpt-image-1',
          prompt: enhancedPrompt,
          n: 1,
          size,
        };
        
        finalPrompt = enhancedPrompt;

        console.log(`🚀 Calling GPT-Image 1 generations API: ${endpoint}`);
        console.log(`📝 Model: gpt-image-1, Size: ${size}`);

        try {
          response = await axios.post(endpoint, requestBody, {
            headers: {
              'Authorization': `Bearer ${this.getApiKey()}`,
              'Content-Type': 'application/json',
            },
            timeout: 120000, // 120 second timeout
          });
        } catch (axiosError: any) {
          console.error('❌ Axios error in generations API:', {
            code: axiosError.code,
            message: axiosError.message,
            status: axiosError.response?.status,
            data: axiosError.response?.data,
          });
          
          if (axiosError.code === 'ECONNABORTED') {
            throw new Error('Request timed out. The gpt-image-1 model may not be available to your organization/region.');
          }
          if (axiosError.response) {
            const errorData = axiosError.response.data;
            console.error('❌ OpenAI generations API Error Response:', JSON.stringify(errorData, null, 2));
            const errorMessage = errorData.error?.message || errorData.error || axiosError.message || 'OpenAI API error';
            throw new Error(errorMessage);
          }
          throw axiosError;
        }
      }

      // Ensure response was assigned
      if (!response) {
        throw new Error('Failed to get response from OpenAI API');
      }

      // Check if response contains an error
      if (response.data?.error) {
        console.error('❌ OpenAI API returned an error:', response.data.error);
        throw new Error(response.data.error.message || response.data.error.code || 'OpenAI API error');
      }

      // GPT-Image 1 returns base64 encoded images in b64_json
      // Format: { data: [{ b64_json: "<base64>" }] }
      
      let imageDataUri: string | undefined;
      
      if (response.data?.data && Array.isArray(response.data.data) && response.data.data[0]) {
        const firstItem = response.data.data[0];
        
        if (firstItem.b64_json) {
          // GPT-Image 1 format: base64 encoded image
          const b64 = firstItem.b64_json;
          // Ensure outputFormat is valid (default to png if not specified)
          const format = outputFormat || 'png';
          imageDataUri = `data:image/${format};base64,${b64}`;
          console.log('✅ Found b64_json in response, converted to data URI');
          console.log('✅ Base64 length:', b64.length);
          console.log('✅ Image format:', format);
          console.log('✅ Data URI prefix:', imageDataUri.substring(0, 50));
          
          // Validate base64 data is not empty or too short
          if (!b64 || b64.length < 100) {
            console.error('❌ Base64 data is too short or empty:', b64?.length || 0);
            throw new Error('Invalid base64 image data from API');
          }
        } else if (firstItem.url) {
          // Fallback: DALL-E style URL (shouldn't happen with GPT-Image 1, but handle it)
          imageDataUri = firstItem.url;
          console.log('✅ Found URL in response (unexpected for GPT-Image 1)');
        }
      }

      if (!imageDataUri) {
        console.error('❌ Could not find image in response:', JSON.stringify(response.data, null, 2).substring(0, 1000));
        throw new Error('Invalid response from GPT-Image 1 API: No b64_json found');
      }
      
      console.log('✅ GPT-Image 1 generation successful');

      return {
        success: true,
        imageUrl: imageDataUri,
        usage: response.data.usage,
      };
    } catch (error: any) {
      console.error('❌ GPT-Image 1 API Error:', error);
      
      let errorMessage = 'We are experiencing high demand. Please try again in a moment.';
      
      if (error.message) {
        errorMessage = error.message;
      } else if (error.response) {
        const errorData = error.response.data;
        console.error('Error response:', errorData);
        
        if (errorData.error?.message) {
          errorMessage = errorData.error.message;
        } else if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.error) {
          errorMessage = String(errorData.error);
        }
      }

      // If model availability issues, provide helpful message
      if (errorMessage.includes('model') || errorMessage.includes('not available') || errorMessage.includes('invalid') || errorMessage.includes('timeout')) {
        console.warn('⚠️ gpt-image-1 may not be available to your organization/region. Check OpenAI Platform for availability.');
      }

      return {
        success: false,
        error: errorMessage,
      };
    }
  }
}

// Export singleton instance
export const gptImageService = new GPTImageService();

// Export class for custom instances
export { GPTImageService };

