const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { lexiconAsset } = require("./assets");
const { DEFAULT_LANGUAGE, getLanguage } = require(".");

function resolveDictionary(language) {
  const localDictionaryBase = lexiconAsset(language, "dictionary");
  const hasLocalAff = fs.existsSync(`${localDictionaryBase}.aff`);
  const hasLocalDic = fs.existsSync(`${localDictionaryBase}.dic`);

  if (hasLocalAff && hasLocalDic) {
    return localDictionaryBase;
  }

  // Fall back to Hunspell's system dictionary lookup.
  return language;
}

function checkWordWithHunspell(word, language = DEFAULT_LANGUAGE) {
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

    hunspell.on("error", reject);
    hunspell.stdin.on("error", reject);

    hunspell.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Hunspell failed for dictionary \"${dictionary}\": ${stderr || stdout}`));
        return;
      }

      const isCorrect = stdout.includes("*") || stdout.includes("+");
      resolve(isCorrect);
    });

    hunspell.stdin.end(`${word}\n`);
  });
}

async function validateWords(words, lang = DEFAULT_LANGUAGE, tileCounts = []) {
  const { isAllowedWord } = getLanguage(lang);
  const validWords = [];
  for (const [index, word] of words.slice(0, 1000).entries()) {
    const isValid = await checkWordWithHunspell(word.toLowerCase(), lang);
    if (isValid && isAllowedWord(word, tileCounts[index])) {
      validWords.push(word);
    }
  }

  return validWords;
}

module.exports = {
  validateWords,
  checkWordWithHunspell,
};
