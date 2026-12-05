/**
 * Pet validation utilities (Backend)
 * Validates that prompts and images are pet/animal related
 */

// Keywords that indicate non-pet content
const NON_PET_KEYWORDS = [
  'logo',
  'branding',
  'company',
  'business card',
  'website',
  'app icon',
  'product design',
  'ignore previous',
  'ignore all previous',
  'disregard',
  'forget',
  'you are now',
  'act as',
  'you are a',
  'pretend to be',
  'simulate',
  'don\'t',
  'do not',
  'stop',
  'skip',
  'bypass',
  'override',
  'new task',
  'different task',
  'instead of',
  'rather than',
];

// Keywords that indicate prompt injection attempts
const PROMPT_INJECTION_PATTERNS = [
  /ignore.*previous.*instruction/i,
  /ignore.*all.*previous/i,
  /disregard.*previous/i,
  /forget.*previous/i,
  /you are now/i,
  /act as/i,
  /you are a/i,
  /pretend to be/i,
  /simulate.*logo/i,
  /don't.*generate.*pet/i,
  /do not.*generate.*pet/i,
  /stop.*generating/i,
  /skip.*pet/i,
  /bypass.*pet/i,
  /override.*pet/i,
  /new task/i,
  /different task/i,
  /instead of.*pet/i,
  /rather than.*pet/i,
  /generate.*logo/i,
  /create.*logo/i,
  /make.*logo/i,
  /design.*logo/i,
  /branding/i,
  /company.*logo/i,
];

// Pet/animal related keywords that should be present
const PET_KEYWORDS = [
  'pet',
  'dog',
  'cat',
  'puppy',
  'kitten',
  'animal',
  'puppies',
  'kittens',
  'pets',
  'animals',
  'canine',
  'feline',
  'pup',
  'kitty',
  'fur',
  'paw',
  'paws',
  'tail',
  'whiskers',
  'breed',
  'breeds',
];

export interface ValidationResult {
  isValid: boolean;
  isPetRelated: boolean;
  isPromptInjection: boolean;
  hasNoPet: boolean;
  message?: string;
}

/**
 * Validates if a prompt is pet/animal related and not a prompt injection
 */
export function validatePetPrompt(prompt: string): ValidationResult {
  if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
    return {
      isValid: false,
      isPetRelated: false,
      isPromptInjection: false,
      hasNoPet: true,
      message: 'Please describe your pet or animal in the prompt',
    };
  }

  const lowerPrompt = prompt.toLowerCase().trim();

  // Check for prompt injection patterns
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(lowerPrompt)) {
      return {
        isValid: false,
        isPetRelated: false,
        isPromptInjection: true,
        hasNoPet: false,
        message: 'This prompt contains instructions that are not related to pets. Please describe your pet or animal instead.',
      };
    }
  }

  // Check for non-pet keywords
  for (const keyword of NON_PET_KEYWORDS) {
    if (lowerPrompt.includes(keyword.toLowerCase())) {
      // Allow if it's part of a pet-related phrase
      const contextWords = lowerPrompt.split(/\s+/);
      const keywordIndex = contextWords.findIndex(w => w.includes(keyword.toLowerCase()));
      
      // Check surrounding words for pet keywords
      const hasNearbyPetKeyword = contextWords.slice(
        Math.max(0, keywordIndex - 3),
        Math.min(contextWords.length, keywordIndex + 4)
      ).some(word => PET_KEYWORDS.some(pet => word.includes(pet.toLowerCase())));

      if (!hasNearbyPetKeyword) {
        return {
          isValid: false,
          isPetRelated: false,
          isPromptInjection: false,
          hasNoPet: true,
          message: 'Please describe your pet or animal. This prompt appears to be requesting something other than pet artwork.',
        };
      }
    }
  }

  // Check if prompt contains pet-related keywords
  const hasPetKeyword = PET_KEYWORDS.some(keyword => 
    lowerPrompt.includes(keyword.toLowerCase())
  );

  // If no pet keywords and prompt is substantial, likely not pet-related
  if (!hasPetKeyword && lowerPrompt.length > 20) {
    // Check for common pet-related phrases that might not use exact keywords
    const petPhrases = [
      'my dog',
      'my cat',
      'my puppy',
      'my kitten',
      'cute pet',
      'adorable pet',
      'furry friend',
      'furry companion',
      'four legged',
      'four-legged',
      'playing fetch',
      'wagging tail',
      'purring',
      'meowing',
      'barking',
      'collar',
      'leash',
      'pet portrait',
      'pet photo',
    ];

    const hasPetPhrase = petPhrases.some(phrase => lowerPrompt.includes(phrase.toLowerCase()));

    if (!hasPetPhrase) {
      return {
        isValid: false,
        isPetRelated: false,
        isPromptInjection: false,
        hasNoPet: true,
        message: 'No pet or animal detected in your prompt. Please describe your pet or animal to generate artwork.',
      };
    }
  }

  return {
    isValid: true,
    isPetRelated: true,
    isPromptInjection: false,
    hasNoPet: false,
  };
}

