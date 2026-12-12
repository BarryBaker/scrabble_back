const { resolve, join } = require("node:path");

const lexiconsPath = resolve(__dirname, "../../data/lexicons");

function lexiconAsset(code, filename) {
  return join(lexiconsPath, code, filename);
}

module.exports = { lexiconAsset };
