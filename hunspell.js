const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { isAllowedHungarianWord } = require("./hungarian-word-rules");

function resolveDictionary(language) {
  const localDictionaryBase = path.join(__dirname, "hunspell_dictionaries", language);
  const hasLocalAff = fs.existsSync(`${localDictionaryBase}.aff`);
  const hasLocalDic = fs.existsSync(`${localDictionaryBase}.dic`);

  if (hasLocalAff && hasLocalDic) {
    return localDictionaryBase;
  }

  // Fall back to Hunspell's system dictionary lookup.
  return language;
}

function checkWordWithHunspell(word, language = "hu_HU") {
  return new Promise((resolve, reject) => {
    const dictionary = resolveDictionary(language);
    const hunspell = spawn("hunspell", ["-i", "UTF-8", "-d", dictionary]);

    let stdout = "";
    let stderr = "";

    hunspell.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    hunspell.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    hunspell.on("error", (error) => {
      reject(error);
    });

    hunspell.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Hunspell failed for dictionary \"${dictionary}\": ${stderr || stdout}`));
        return;
      }

      const isCorrect = stdout.includes("*") || stdout.includes("+");
      resolve(isCorrect);
    });

    hunspell.stdin.write(`${word}\n`);
    hunspell.stdin.end();
  });
}
async function validateWords(words, lang = "hu_HU", tileCounts = []) {
  const validWords = [];
  for (const [index, word] of words.slice(0, 1000).entries()) {
    const isValid = await checkWordWithHunspell(word.toLowerCase(), lang);
    if (
      isValid &&
      (lang !== "hu_HU" || isAllowedHungarianWord(word, tileCounts[index]))
    ) {
      validWords.push(word);
    }
  }

  return validWords;
}

module.exports = {
  validateWords,
  checkWordWithHunspell,
};
