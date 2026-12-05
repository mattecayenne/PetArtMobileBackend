import axios, { AxiosInstance } from 'axios';

export interface AddressSuggestion {
  streetAddress: string;
  city: string;
  state: string;
  postalCode: string;
  fullAddress: string;
}

export class GooglePlacesService {
  private api: AxiosInstance;
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.api = axios.create({
      baseURL: 'https://maps.googleapis.com/maps/api',
      timeout: 10000,
    });
  }

  /**
   * Get address autocomplete suggestions
   */
  async getAutocompleteSuggestions(
    query: string,
    country: string = 'us'
  ): Promise<AddressSuggestion[]> {
    try {
      const response = await this.api.get('/place/autocomplete/json', {
        params: {
          input: query,
          key: this.apiKey,
          types: 'address',
          components: `country:${country.toLowerCase()}`,
          language: 'en',
        },
      });

      if (response.data.status !== 'OK' && response.data.status !== 'ZERO_RESULTS') {
        console.error('Google Places API error:', response.data.status, response.data.error_message);
        return [];
      }

      if (!response.data.predictions || response.data.predictions.length === 0) {
        return [];
      }

      // Get place details for each prediction to extract structured address
      const suggestions: AddressSuggestion[] = [];
      
      for (const prediction of response.data.predictions.slice(0, 5)) {
        try {
          const placeDetails = await this.getPlaceDetails(prediction.place_id);
          if (placeDetails) {
            suggestions.push(placeDetails);
          }
        } catch (error) {
          console.error('Error getting place details:', error);
          // Fallback to using the description if details fail
          const address = this.parseAddressFromDescription(prediction.description);
          if (address) {
            suggestions.push(address);
          }
        }
      }

      return suggestions;
    } catch (error: any) {
      console.error('Google Places autocomplete error:', error);
      throw new Error(`Failed to fetch address suggestions: ${error.message}`);
    }
  }

  /**
   * Get place details by place_id
   */
  private async getPlaceDetails(placeId: string): Promise<AddressSuggestion | null> {
    try {
      const response = await this.api.get('/geocode/json', {
        params: {
          place_id: placeId,
          key: this.apiKey,
          language: 'en',
        },
      });

      if (response.data.status !== 'OK' || !response.data.results || response.data.results.length === 0) {
        return null;
      }

      const result = response.data.results[0];
      return this.parseAddressComponents(result);
    } catch (error) {
      console.error('Error fetching place details:', error);
      return null;
    }
  }

  /**
   * Parse address components from Google Places result
   */
  private parseAddressComponents(result: any): AddressSuggestion | null {
    const components = result.address_components || [];
    
    let streetNumber = '';
    let route = '';
    let city = '';
    let state = '';
    let postalCode = '';

    for (const component of components) {
      const types = component.types || [];
      
      if (types.includes('street_number')) {
        streetNumber = component.long_name;
      } else if (types.includes('route')) {
        route = component.long_name;
      } else if (types.includes('locality') || types.includes('sublocality')) {
        city = component.long_name;
      } else if (types.includes('administrative_area_level_1')) {
        state = component.short_name;
      } else if (types.includes('postal_code')) {
        postalCode = component.long_name;
      }
    }

    const streetAddress = `${streetNumber} ${route}`.trim();
    
    if (!streetAddress || !city || !state) {
      return null;
    }

    return {
      streetAddress,
      city,
      state,
      postalCode: postalCode || '',
      fullAddress: result.formatted_address || `${streetAddress}, ${city}, ${state} ${postalCode}`,
    };
  }

  /**
   * Fallback: Parse address from description string
   */
  private parseAddressFromDescription(description: string): AddressSuggestion | null {
    const parts = description.split(',').map(p => p.trim());
    
    if (parts.length < 3) {
      return null;
    }

    const streetAddress = parts[0];
    const city = parts[1] || '';
    const stateZip = parts[2] || '';
    
    const stateZipMatch = stateZip.match(/^([A-Z]{2})\s+(\d{5}(?:-\d{4})?)/);
    const state = stateZipMatch ? stateZipMatch[1] : '';
    const postalCode = stateZipMatch ? stateZipMatch[2] : '';

    if (!streetAddress || !city || !state) {
      return null;
    }

    return {
      streetAddress,
      city,
      state,
      postalCode,
      fullAddress: description,
    };
  }

  /**
   * Validate address using Geocoding API
   */
  async validateAddress(
    line1: string,
    city: string,
    postalCode: string,
    state: string,
    country: string = 'us'
  ): Promise<{ valid: boolean; errors: string[]; normalizedAddress?: AddressSuggestion }> {
    try {
      const addressString = `${line1}, ${city}, ${state} ${postalCode}, ${country.toUpperCase()}`;
      
      const response = await this.api.get('/geocode/json', {
        params: {
          address: addressString,
          key: this.apiKey,
          language: 'en',
        },
      });

      if (response.data.status === 'ZERO_RESULTS') {
        return {
          valid: false,
          errors: ['Address not found. Please verify the street address, city, postal code, and state match.'],
        };
      }

      if (response.data.status !== 'OK' || !response.data.results || response.data.results.length === 0) {
        return {
          valid: false,
          errors: ['Unable to validate address. Please check your address and try again.'],
        };
      }

      const result = response.data.results[0];
      const normalizedAddress = this.parseAddressComponents(result);

      if (!normalizedAddress) {
        return {
          valid: false,
          errors: ['Unable to parse address components.'],
        };
      }

      const errors: string[] = [];
      
      if (normalizedAddress.state.toUpperCase() !== state.toUpperCase()) {
        errors.push(`State mismatch. Expected ${state}, but address is in ${normalizedAddress.state}.`);
      }

      if (!normalizedAddress.city.toLowerCase().includes(city.toLowerCase()) && 
          !city.toLowerCase().includes(normalizedAddress.city.toLowerCase())) {
        errors.push(`City mismatch. Expected ${city}, but address is in ${normalizedAddress.city}.`);
      }

      if (postalCode && normalizedAddress.postalCode) {
        const inputZip = postalCode.replace(/\D/g, '').substring(0, 5);
        const normalizedZip = normalizedAddress.postalCode.replace(/\D/g, '').substring(0, 5);
        if (inputZip !== normalizedZip) {
          errors.push(`Postal code mismatch. Expected ${postalCode}, but address has ${normalizedAddress.postalCode}.`);
        }
      }

      return {
        valid: errors.length === 0,
        errors,
        normalizedAddress: errors.length === 0 ? normalizedAddress : undefined,
      };
    } catch (error: any) {
      console.error('Google Places validation error:', error);
      return {
        valid: false,
        errors: ['Address validation failed. Please check your address and try again.'],
      };
    }
  }
}
