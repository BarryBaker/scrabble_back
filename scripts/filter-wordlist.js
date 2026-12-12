const fs = require("node:fs");
const { createInterface } = require("node:readline");
const { pipeline } = require("node:stream/promises");
const { getLanguage } = require("../src/languages");
const { checkWordWithHunspell } = require("../src/languages/hunspell");

async function main(code, inputPath, outputPath) {
  if (!code || !inputPath || !outputPath) {
    throw new Error("Usage: node scripts/filter-wordlist.js <locale> <input> <output>");
  }
  getLanguage(code);

  await pipeline(
    fs.createReadStream(inputPath, { encoding: "utf8" }),
    async function* (source) {
      const lines = createInterface({ input: source, crlfDelay: Infinity });
      for await (const line of lines) {
        const word = line.trim();
        if (!word || /[ -]/.test(word)) continue;
        if (await checkWordWithHunspell(word.toLowerCase(), code)) yield `${word}\n`;
      }
    },
    fs.createWriteStream(outputPath, { flags: "wx" }),
  );
}

main(...process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
