const fs = require("node:fs");
const path = require("node:path");
const { gunzipSync } = require("node:zlib");

const indexPath = path.join(__dirname, "hungarian-lexicon.bin.gz");
const magic = "HUW1";
const headerSize = 12;
const characterBits = 9;
const characterMask = (1 << characterBits) - 1;

class HungarianLexicon {
  constructor(data) {
    this.data = data;
    if (data.toString("ascii", 0, 4) !== magic) {
      throw new Error("Unrecognized Hungarian bot lexicon. Run npm run build:hu-lexicon.");
    }
    const stateCount = data.readUInt32LE(4);
    this.wordCount = data.readUInt32LE(8);
    this.root = stateCount - 1;
    this.edgesStart = headerSize + (stateCount + 1) * 4;
  }

  stateOffset(state) {
    return this.data.readUInt32LE(headerSize + state * 4);
  }

  follow(state, spelling) {
    for (let i = 0; i < spelling.length; i++) {
      const character = spelling.charCodeAt(i);
      const start = this.stateOffset(state) >>> 1;
      const end = this.stateOffset(state + 1) >>> 1;
      state = -1;
      for (let edge = start; edge < end; edge++) {
        const transition = this.data.readUInt32LE(this.edgesStart + edge * 4);
        if ((transition & characterMask) === character) {
          state = transition >>> characterBits;
          break;
        }
      }
      if (state === -1) return -1;
    }
    return state;
  }

  isValidWord(word) {
    const state = this.follow(this.root, word.toUpperCase());
    return state !== -1 && this.isTerminalState(state);
  }

  advance(state, tile) {
    const target = this.follow(state, tile);
    return target === -1 ? null : target;
  }

  isTerminalState(state) {
    return (this.stateOffset(state) & 1) === 1;
  }

}

let lexicon;
function getHungarianLexicon() {
  lexicon ??= new HungarianLexicon(gunzipSync(fs.readFileSync(indexPath)));
  return lexicon;
}

module.exports = { getHungarianLexicon, indexPath, magic, headerSize, characterBits };
