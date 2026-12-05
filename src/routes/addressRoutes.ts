import { verifyFirebaseToken } from '../lib/firebaseAdmin';
import express, { Request, Response } from 'express';
import Joi from 'joi';
import { GooglePlacesService } from '../lib/googlePlacesService';

const router = express.Router();
router.use(verifyFirebaseToken);

// Initialize Google Places service if API key is available
const googlePlacesApiKey = process.env.GOOGLE_PLACES_API_KEY;
const googlePlacesService = googlePlacesApiKey 
  ? new GooglePlacesService(googlePlacesApiKey)
  : null;

// Validation schemas
const autocompleteSchema = Joi.object({
  query: Joi.string().min(3).required(),
  country: Joi.string().length(2).default('US'),
});

const validateAddressSchema = Joi.object({
  line1: Joi.string().required(),
  city: Joi.string().required(),
  postalCode: Joi.string().required(),
  state: Joi.string().required(),
  country: Joi.string().length(2).default('US'),
});

/**
 * POST /api/address/autocomplete
 * Get address suggestions based on partial street address
 */
router.post('/autocomplete', async (req: Request, res: Response) => {
  try {
    console.log('📥 Address autocomplete request received:', {
      body: req.body,
      headers: req.headers,
    });

    const { error, value } = autocompleteSchema.validate(req.body);
    if (error) {
      console.error('❌ Validation error:', error.details);
      return res.status(400).json({
        error: 'Invalid request',
        details: error.details[0].message,
      });
    }

    const { query, country } = value;
    console.log('🔍 Processing autocomplete:', { query, country });

    if (!googlePlacesService) {
      console.warn('⚠️ Google Places API key not configured, returning empty suggestions');
      return res.json({
        suggestions: [],
      });
    }

    try {
      const suggestions = await googlePlacesService.getAutocompleteSuggestions(query, country);
      console.log('✅ Returning Google Places suggestions:', { count: suggestions.length });
      return res.json({
        suggestions,
      });
    } catch (error: any) {
      console.error('❌ Google Places autocomplete error:', error);
      return res.status(500).json({
        error: 'Failed to fetch address suggestions',
        details: error.message || 'Unknown error',
      });
    }
  } catch (error: any) {
    console.error('❌ Address autocomplete error:', {
      message: error?.message,
      name: error?.name,
      stack: error?.stack,
    });
    return res.status(500).json({
      error: 'Failed to fetch address suggestions',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/address/validate
 * Validate that an address exists and matches the provided components
 */
router.post('/validate', async (req: Request, res: Response) => {
  try {
    const { error, value } = validateAddressSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: 'Invalid request',
        details: error.details[0].message,
      });
    }

    const { line1, city, postalCode, state, country } = value;

    // Basic format validation first
    const basicErrors: string[] = [];
    
    if (!line1.trim()) {
      basicErrors.push('Street address is required');
    }
    if (!city.trim()) {
      basicErrors.push('City is required');
    }
    if (!postalCode.trim()) {
      basicErrors.push('Postal code is required');
    }
    if (!state.trim()) {
      basicErrors.push('State is required');
    }

    if (basicErrors.length > 0) {
      return res.json({
        valid: false,
        errors: basicErrors,
      });
    }

    // Use Google Places API for validation if available
    if (!googlePlacesService) {
      console.warn('⚠️ Google Places API key not configured, returning basic validation');
      return res.json({
        valid: true,
        errors: [],
        normalizedAddress: {
          line1: line1.trim(),
          city: city.trim(),
          state: state.trim(),
          postalCode: postalCode.trim(),
        },
      });
    }

    try {
      const validationResult = await googlePlacesService.validateAddress(
        line1.trim(),
        city.trim(),
        postalCode.trim(),
        state.trim(),
        country
      );

      return res.json(validationResult);
    } catch (error: any) {
      console.error('❌ Google Places validation error:', error);
      return res.status(500).json({
        valid: false,
        errors: ['Address validation failed. Please check your address and try again.'],
        details: error.message || 'Unknown error',
      });
    }
  } catch (error) {
    console.error('Address validation error:', error);
    return res.status(500).json({
      valid: false,
      errors: ['Address validation failed'],
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;

