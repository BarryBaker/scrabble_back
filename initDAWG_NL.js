const DAWG = require("./DAWG");
const fs = require("fs");
const path = require("path");

function initializeDawgNL() {
  const dawg = new DAWG();
  const wordlistPath = path.join(__dirname, "wordlist_NL.txt");

  console.log("Building Dutch DAWG from wordlist...");
  dawg.loadFromFile(wordlistPath);

  const cacheFile = path.join(__dirname, "dawg-cache-nl.json");
  console.log(`\nCaching Dutch DAWG to ${cacheFile}...`);
  fs.writeFileSync(cacheFile, JSON.stringify(dawg.root, null, 2));
  console.log("Dutch DAWG cache saved successfully!");

  return dawg;
}

function loadDawgFromCacheNL() {
  const cacheFile = path.join(__dirname, "dawg-cache-nl.json");

  if (fs.existsSync(cacheFile)) {
    console.log("Loading Dutch DAWG from cache...");
    const root = JSON.parse(fs.readFileSync(cacheFile, "utf-8"));
    const dawg = new DAWG();
    dawg.root = root;
    console.log("Dutch DAWG loaded from cache successfully!");
    return dawg;
  } else {
    console.log("Dutch DAWG cache not found. Building from wordlist...");
    return initializeDawgNL();
  }
}

if (require.main === module) {
  initializeDawgNL();
}

module.exports = { loadDawgFromCacheNL, initializeDawgNL };
