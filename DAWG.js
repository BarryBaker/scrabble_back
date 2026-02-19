const fs = require("fs");

/**
 * DAWG (Directed Acyclic Word Graph) - efficient data structure for prefix searching
 * Merges common suffixes to save memory and improve performance compared to Trie
 */
class DAWG {
  constructor() {
    this.root = {};
    this.nodeCache = {}; // For suffix merging
  }

  /**
   * Build DAWG from a sorted array of words
   * Words MUST be sorted for efficient suffix merging
   */
  build(words) {
    if (words.length === 0) return;

    let uncheckedNodes = [];
    let minimizedNodes = this.root;
    let previousWord = "";

    for (const word of words) {
      // Find common prefix length
      let commonPrefixLen = 0;
      for (let i = 0; i < Math.min(word.length, previousWord.length); i++) {
        if (word[i] === previousWord[i]) {
          commonPrefixLen++;
        } else {
          break;
        }
      }

      // Minimize nodes that are no longer being used
      for (let i = uncheckedNodes.length; i > commonPrefixLen; i--) {
        this._minimize(uncheckedNodes, i - 1);
      }

      // Create new nodes for the remaining suffix
      for (let i = commonPrefixLen; i < word.length; i++) {
        const char = word[i];
        if (!uncheckedNodes[i]) {
          uncheckedNodes[i] = {
            parent: uncheckedNodes[i - 1] || minimizedNodes,
            char,
          };
        }
        uncheckedNodes[i] = uncheckedNodes[i].children || {};
        uncheckedNodes[i].parent.children =
          uncheckedNodes[i].parent.children || {};
        uncheckedNodes[i].parent.children[char] = uncheckedNodes[i];
      }

      // Mark end of word
      uncheckedNodes[word.length - 1].isWord = true;
      previousWord = word;
    }

    // Minimize remaining unchecked nodes
    for (let i = uncheckedNodes.length; i > 0; i--) {
      this._minimize(uncheckedNodes, i - 1);
    }
  }

  /**
   * Simplified DAWG build using object-based node representation
   * More practical implementation for Scrabble vocabulary
   */
  buildSimple(words) {
    const root = {};

    for (const word of words) {
      let node = root;
      for (const char of word) {
        if (!node[char]) {
          node[char] = {};
        }
        node = node[char];
      }
      node["$"] = true; // Mark end of word
    }

    this.root = root;
  }

  /**
   * Load DAWG from a wordlist file
   */
  loadFromFile(filepath) {
    console.time("DAWG Build Time");
    const words = fs
      .readFileSync(filepath, "utf-8")
      .split("\n")
      .map((w) => w.trim())
      .filter((w) => w.length > 0);

    console.log(`Loading ${words.length} words...`);
    this.buildSimple(words);
    console.timeEnd("DAWG Build Time");
    console.log(`DAWG built successfully with ${words.length} words`);
  }

  /**
   * Find all words that start with the given prefix
   */
  findWithPrefix(prefix) {
    const results = [];
    let node = this.root;

    // Navigate to the prefix node
    for (const char of prefix) {
      if (!node[char]) {
        return results; // Prefix not found
      }
      node = node[char];
    }

    // DFS to find all words from this node
    this._dfsCollect(node, prefix, results);
    return results;
  }

  /**
   * Check if a word exists in the DAWG
   */
  hasWord(word) {
    let node = this.root;
    for (const char of word) {
      if (!node[char]) {
        return false;
      }
      node = node[char];
    }
    return node["$"] === true;
  }

  /**
   * Get all valid extensions for a given prefix
   * Returns only the suffixes to append
   */
  getExtensions(prefix) {
    const results = [];
    let node = this.root;

    for (const char of prefix) {
      if (!node[char]) {
        return results;
      }
      node = node[char];
    }

    this._dfsCollectSuffixes(node, "", results);
    return results;
  }

  /**
   * Internal DFS to collect all words from current node
   */
  _dfsCollect(node, currentWord, results) {
    if (node["$"] === true) {
      results.push(currentWord);
    }

    for (const [char, childNode] of Object.entries(node)) {
      if (char !== "$") {
        this._dfsCollect(childNode, currentWord + char, results);
      }
    }
  }

  /**
   * Internal DFS to collect suffixes only
   */
  _dfsCollectSuffixes(node, currentSuffix, results) {
    if (node["$"] === true) {
      results.push(currentSuffix);
    }

    for (const [char, childNode] of Object.entries(node)) {
      if (char !== "$") {
        this._dfsCollectSuffixes(childNode, currentSuffix + char, results);
      }
    }
  }

  /**
   * Minimize a node based on suffix
   */
  _minimize(uncheckedNodes, position) {
    const node = uncheckedNodes[position];
    const signature = JSON.stringify(node);

    if (this.nodeCache[signature]) {
      node.parent.children[node.char] = this.nodeCache[signature];
    } else {
      this.nodeCache[signature] = node;
    }

    uncheckedNodes.pop();
  }

  /**
   * Get basic stats about the DAWG
   */
  getStats() {
    const nodeCount = this._countNodes(this.root);
    const edgeCount = this._countEdges(this.root);

    return {
      nodeCount,
      edgeCount,
      cacheSize: Object.keys(this.nodeCache).length,
    };
  }

  _countNodes(node) {
    let count = 1;
    for (const [key, child] of Object.entries(node)) {
      if (key !== "$") {
        count += this._countNodes(child);
      }
    }
    return count;
  }

  _countEdges(node) {
    let count = 0;
    for (const [key, child] of Object.entries(node)) {
      if (key !== "$") {
        count += 1 + this._countEdges(child);
      }
    }
    return count;
  }
}

module.exports = DAWG;
