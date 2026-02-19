const DAWG = require("./DAWG");
const fs = require("fs");
const path = require("path");

/**
 * Initialize and cache the DAWG for the Scrabble game
 * Run this once to build the DAWG from wordlist
 */

function initializeDawg() {
  const dawg = new DAWG();
  const wordlistPath = path.join(__dirname, "wordlist.txt");

  console.log("Building DAWG from wordlist...");
  dawg.loadFromFile(wordlistPath);

  // Get some statistics
  const stats = dawg.getStats();
  console.log("\nDAWG Statistics:");
  console.log(`  Total Nodes: ${stats.nodeCount}`);
  console.log(`  Total Edges: ${stats.edgeCount}`);
  console.log(`  Node Cache Size: ${stats.cacheSize}`);

  // Test some queries
  console.log("\n--- Testing Prefix Queries ---");

  testPrefixQueries(dawg, ["SCRAB", "CAT", "DOG", "Z", "PLAY"]);

  // Cache the DAWG structure to JSON for faster loading
  const cacheFile = path.join(__dirname, "dawg-cache.json");
  console.log(`\nCaching DAWG to ${cacheFile}...`);
  fs.writeFileSync(cacheFile, JSON.stringify(dawg.root, null, 2));
  console.log("Cache saved successfully!");

  return dawg;
}

function testPrefixQueries(dawg, prefixes) {
  for (const prefix of prefixes) {
    const words = dawg.findWithPrefix(prefix);
    const extensions = dawg.getExtensions(prefix);
    console.log(`\nPrefix: "${prefix}"`);
    console.log(`  Found words: ${words.length}`);
    if (words.length <= 10) {
      console.log(`  Words: ${words.join(", ")}`);
    } else {
      console.log(`  Sample: ${words.slice(0, 10).join(", ")}...`);
    }
    console.log(`  Extensions: ${extensions.length}`);
    if (extensions.length <= 10) {
      console.log(`  Suffixes: ${extensions.join(", ")}`);
    } else {
      console.log(
        `  Sample suffixes: ${extensions.slice(0, 10).join(", ")}...`,
      );
    }
  }
}

function loadDawgFromCache() {
  const cacheFile = path.join(__dirname, "dawg-cache.json");

  if (fs.existsSync(cacheFile)) {
    console.log("Loading DAWG from cache...");
    const root = JSON.parse(fs.readFileSync(cacheFile, "utf-8"));
    const dawg = new DAWG();
    dawg.root = root;
    console.log("DAWG loaded from cache successfully!");
    return dawg;
  } else {
    console.log("Cache not found. Building from wordlist...");
    return initializeDawg();
  }
}

// Run initialization
if (require.main === module) {
  const dawg = initializeDawg();

  // Quick verification
  console.log("\n--- Word Verification ---");
  const testWords = ["SCRABBLE", "CAT", "HELLO", "ZZZZZZ", "PLAY"];
  testWords.forEach((word) => {
    const exists = dawg.hasWord(word);
    console.log(`"${word}" exists: ${exists}`);
  });
}

module.exports = { initializeDawg, loadDawgFromCache };
