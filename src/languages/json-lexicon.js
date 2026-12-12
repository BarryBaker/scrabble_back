const fs = require("node:fs");

class JsonLexicon {
  constructor(root) {
    this.root = root;
  }

  advance(state, tile) {
    for (const character of tile) {
      state = state[character];
      if (!state) return null;
    }
    return state;
  }

  isTerminalState(state) {
    return state.$ === true;
  }

  isValidWord(word) {
    const state = this.advance(this.root, word.toUpperCase());
    return state !== null && this.isTerminalState(state);
  }
}

function buildJsonIndex(wordlistPath) {
  const root = {};
  const lines = fs.readFileSync(wordlistPath, "utf8").split("\n");

  for (const line of lines) {
    const word = line.trim();
    if (!word) continue;

    let node = root;
    for (const character of word) {
      node[character] ??= {};
      node = node[character];
    }
    node.$ = true;
  }

  return root;
}

function loadJsonLexicon({ indexPath, wordlistPath }) {
  const root = fs.existsSync(indexPath)
    ? JSON.parse(fs.readFileSync(indexPath, "utf8"))
    : buildJsonIndex(wordlistPath);
  return new JsonLexicon(root);
}

module.exports = { buildJsonIndex, loadJsonLexicon };
