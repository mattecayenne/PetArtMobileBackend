// Bad word filter - filters profanity and inappropriate content
// In production, you might want to use a more comprehensive library

const BAD_WORDS = [
  // Add your list of bad words here
  // For now, using a basic list - you should expand this
  'fuck', 'bitch', 'asshole', 'rape', 'raping', 'rapist', 'cunt', 'asshole', 'hohol', 'racism', 'racist', 'fucker', 'retard', 'retarded', 'sybau', 'stfu', 'clitoris', 'nigger', 'faggot', 'nigga', 'niggas', 'niggers', 'dick', 'penis', 'vagina', 'pussy', 'pedo', 'pedophile', 'sex', 'porn', 'assault', 'sexual', 'nazi', 'hitler', 'anal', 'anus', 'cum', 'hoe', 'whore', 'prostitute', 'prostitution',
  // Add more as needed
];

/**
 * Filter bad words from text
 * @param text - Text to filter
 * @returns Filtered text with bad words replaced with asterisks
 */
export function filterBadWords(text: string): string {
  if (!text) return text;

  let filtered = text;
  
  // Create regex pattern for bad words (case insensitive, word boundaries)
  BAD_WORDS.forEach(word => {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    filtered = filtered.replace(regex, '*'.repeat(word.length));
  });

  return filtered;
}

/**
 * Check if text contains bad words
 * @param text - Text to check
 * @returns True if text contains bad words
 */
export function containsBadWords(text: string): boolean {
  if (!text) return false;

  const lowerText = text.toLowerCase();
  return BAD_WORDS.some(word => {
    const regex = new RegExp(`\\b${word}\\b`, 'i');
    return regex.test(lowerText);
  });
}

