const fs = require("node:fs");
const { getLanguage } = require("../src/languages");
const { buildJsonIndex } = require("../src/languages/json-lexicon");

function main(code) {
  if (!code) throw new Error("Usage: node scripts/build-word-index.js <locale>");
  const { indexPath, wordlistPath } = getLanguage(code).bot;
  if (!wordlistPath) {
    throw new Error(`${code} uses a binary index. Run npm run build:hu-lexicon.`);
  }

  const root = buildJsonIndex(wordlistPath);
  const temporary = `${indexPath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(root, null, 2));
    fs.renameSync(temporary, indexPath);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  console.log(`Built ${code} bot index at ${indexPath}`);
}

try {
  main(process.argv[2]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
