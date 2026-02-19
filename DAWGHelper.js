const { loadDawgFromCache } = require("./initDAWG");

/**
 * DAWGHelper - Integration layer for using DAWG in Scrabble game
 * Provides convenient methods for word validation and prefix searching
 */

class DAWGHelper {
  constructor() {
    this.dawg = null;
    this.initialized = false;
  }

  /**
   * Initialize the DAWG helper
   * Call this once at game startup
   */
  async initialize() {
    if (this.initialized) return;

    console.time("DAWG Initialization");
    this.dawg = loadDawgFromCache();
    this.initialized = true;
    console.timeEnd("DAWG Initialization");
  }

  /**
   * Check if a word is valid
   */
  isValidWord(word) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    return this.dawg.hasWord(word.toUpperCase());
  }

  /**
   * Get all valid words that start with a prefix
   * Useful for word suggestions and game hints
   */
  getWordsWithPrefix(prefix) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    return this.dawg.findWithPrefix(prefix.toUpperCase());
  }

  /**
   * Check if a prefix is valid and could be extended
   * Returns the number of possible extensions
   */
  getPrefixExtensionCount(prefix) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    const extensions = this.dawg.getExtensions(prefix.toUpperCase());
    return extensions.length;
  }

  /**
   * Get possible single-letter extensions for a prefix
   * Useful for determining valid next moves
   */
  getPossibleNextLetters(prefix) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    const upperPrefix = prefix.toUpperCase();
    let node = this.dawg.root;

    // Navigate to prefix node
    for (const char of upperPrefix) {
      if (!node[char]) {
        return [];
      }
      node = node[char];
    }

    // Get all child characters
    const nextLetters = Object.keys(node).filter((key) => key !== "$");
    return nextLetters.sort();
  }

  /**
   * Check if a word could be formed by extending a prefix
   * Returns true if the word starts with prefix and exists in dictionary
   */
  canExtendToWord(prefix, word) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    const upperWord = word.toUpperCase();
    const upperPrefix = prefix.toUpperCase();

    if (!upperWord.startsWith(upperPrefix)) {
      return false;
    }

    return this.dawg.hasWord(upperWord);
  }

  /**
   * Get all valid words that can be formed from a set of letters
   * and start with a given prefix
   *
   * @param {string} prefix - The starting prefix
   * @param {string} availableLetters - String of available letters to form words
   * @returns {Array} Array of valid words
   */
  getValidWordsFromLetters(prefix, availableLetters) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");

    const upperPrefix = prefix.toUpperCase();
    const words = this.dawg.findWithPrefix(upperPrefix);
    const letterCounts = {};

    // Count available letters
    for (const char of availableLetters.toUpperCase()) {
      letterCounts[char] = (letterCounts[char] || 0) + 1;
    }

    // Count prefix letters used
    const prefixCounts = {};
    for (const char of upperPrefix) {
      prefixCounts[char] = (prefixCounts[char] || 0) + 1;
    }

    // Filter words that can be formed with remaining letters
    return words.filter((word) => {
      const needed = {};
      for (const char of word) {
        needed[char] = (needed[char] || 0) + 1;
      }

      for (const [char, count] of Object.entries(needed)) {
        if ((letterCounts[char] || 0) < count) {
          return false;
        }
      }
      return true;
    });
  }

  /**
   * Check if a word is a valid terminal node (complete word)
   * Returns true if the word exists as a valid dictionary entry,
   * false if it's only a prefix or doesn't exist
   *
   * @param {string} word - The word to check
   * @returns {boolean} true if word is valid, false otherwise
   */
  isTerminal(word) {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    const upperWord = word.toUpperCase();
    let node = this.dawg.root;

    // Navigate to the word node
    for (const char of upperWord) {
      if (!node[char]) {
        return false;
      }
      node = node[char];
    }

    // Check if it's a valid word (has the end marker '$')
    return node["$"] === true;
  }

  /**
   * Get statistics about the DAWG
   */
  getStats() {
    if (!this.initialized)
      throw new Error("DAWG not initialized. Call initialize() first.");
    return this.dawg.getStats();
  }
}

// Singleton instance
const dawgHelper = new DAWGHelper();

module.exports = { dawgHelper };
