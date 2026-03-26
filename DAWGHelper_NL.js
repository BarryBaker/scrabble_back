const { loadDawgFromCacheNL } = require("./initDAWG_NL");

class DAWGHelperNL {
  constructor() {
    this.dawg = null;
    this.initialized = false;
  }

  async initialize() {
    if (this.initialized) return;

    console.time("Dutch DAWG Initialization");
    this.dawg = loadDawgFromCacheNL();
    this.initialized = true;
    console.timeEnd("Dutch DAWG Initialization");
  }

  isValidWord(word) {
    if (!this.initialized)
      throw new Error("Dutch DAWG not initialized. Call initialize() first.");
    return this.dawg.hasWord(word.toUpperCase());
  }

  getWordsWithPrefix(prefix) {
    if (!this.initialized)
      throw new Error("Dutch DAWG not initialized. Call initialize() first.");
    return this.dawg.findWithPrefix(prefix.toUpperCase());
  }

  getPossibleNextLetters(prefix) {
    if (!this.initialized)
      throw new Error("Dutch DAWG not initialized. Call initialize() first.");
    const upperPrefix = prefix.toUpperCase();
    let node = this.dawg.root;

    for (const char of upperPrefix) {
      if (!node[char]) return [];
      node = node[char];
    }

    return Object.keys(node).filter((key) => key !== "$").sort();
  }

  isTerminal(word) {
    if (!this.initialized)
      throw new Error("Dutch DAWG not initialized. Call initialize() first.");
    const upperWord = word.toUpperCase();
    let node = this.dawg.root;

    for (const char of upperWord) {
      if (!node[char]) return false;
      node = node[char];
    }

    return node["$"] === true;
  }

  canExtendToWord(prefix, word) {
    if (!this.initialized)
      throw new Error("Dutch DAWG not initialized. Call initialize() first.");
    const upperWord = word.toUpperCase();
    const upperPrefix = prefix.toUpperCase();

    if (!upperWord.startsWith(upperPrefix)) return false;
    return this.dawg.hasWord(upperWord);
  }

  getStats() {
    if (!this.initialized)
      throw new Error("Dutch DAWG not initialized. Call initialize() first.");
    return this.dawg.getStats();
  }
}

// Singleton instance
const dawgHelperNL = new DAWGHelperNL();

module.exports = { dawgHelperNL };
