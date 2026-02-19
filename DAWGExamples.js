const { DAWGHelper } = require("./DAWGHelper");

/**
 * Example usage of DAWG for Scrabble game
 * Demonstrates all key functionality
 */

async function runExamples() {
  const dawg = new DAWGHelper();

  console.log("===== DAWG Scrabble Examples =====\n");

  // Initialize the DAWG
  console.log("1. Initializing DAWG from cache...");
  await dawg.initialize();
  console.log("   ✓ DAWG initialized successfully\n");

  // Word validation
  console.log("2. Word Validation:");
  const wordsToCheck = ["SCRABBLE", "HELLO", "XYZABC", "CAT"];
  for (const word of wordsToCheck) {
    const valid = dawg.isValidWord(word);
    console.log(`   "${word}" is ${valid ? "✓ valid" : "✗ invalid"}`);
  }
  console.log();

  // Prefix extension
  console.log("3. Prefix Extension:");
  const prefixes = ["CAT", "SCRAB", "BOX"];
  for (const prefix of prefixes) {
    const count = dawg.getPrefixExtensionCount(prefix);
    const words = dawg.getWordsWithPrefix(prefix);
    console.log(`   "${prefix}": ${count} extensions found`);
    if (words.length <= 5) {
      console.log(`       Words: ${words.join(", ")}`);
    } else {
      console.log(`       Sample: ${words.slice(0, 5).join(", ")}...`);
    }
  }
  console.log();

  // Get possible next letters
  console.log("4. Possible Next Letters (for autocomplete):");
  for (const prefix of ["SC", "CA", "BOX"]) {
    const nextLetters = dawg.getPossibleNextLetters(prefix);
    console.log(
      `   "${prefix}" → can extend with: ${nextLetters.join(", ") || "(none)"}`,
    );
  }
  console.log();

  // Analyze words to see if they're valid and/or prefixes
  console.log("5. Word Analysis (Valid Word vs Prefix):");
  const wordsToAnalyze = ["CAT", "CATS", "CATA", "SCRABBLE", "SCRAB", "ZZZZ"];
  for (const word of wordsToAnalyze) {
    const info = dawg.getWordInfo(word);
    const status = info.isValidWord ? "✓ Valid Word" : "✗ Not a word";
    const prefix = info.isPrefix
      ? `(also a prefix, can extend with: ${info.canExtendTo.slice(0, 3).join(", ")}...)`
      : "(dead end)";
    console.log(`   "${word}": ${status} ${prefix}`);
  }
  console.log();

  // Check word extension
  console.log("6. Can Extend Prefix to Word:");
  const testCases = [
    { prefix: "CAT", word: "CATS" },
    { prefix: "CAT", word: "DOG" },
    { prefix: "SCR", word: "SCRABBLE" },
    { prefix: "PLAY", word: "PLAYING" },
  ];
  for (const { prefix, word } of testCases) {
    const canExtend = dawg.canExtendToWord(prefix, word);
    console.log(`   "${prefix}" → "${word}": ${canExtend ? "✓ yes" : "✗ no"}`);
  }
  console.log();

  // Get valid words from available letters
  console.log("7. Get Valid Words from Available Letters:");
  const testLetters = [
    { prefix: "CA", letters: "CATS" },
    { prefix: "PL", letters: "PLAYINGD" },
    { prefix: "B", letters: "BOXED" },
  ];
  for (const { prefix, letters } of testLetters) {
    const validWords = dawg.getValidWordsFromLetters(prefix, letters);
    console.log(`   Prefix: "${prefix}", Letters: "${letters}"`);
    console.log(`       Valid words: ${validWords.join(", ") || "(none)"}`);
  }
  console.log();

  // Get statistics
  console.log("8. DAWG Statistics:");
  const stats = dawg.getStats();
  console.log(`   Total Nodes: ${stats.nodeCount}`);
  console.log(`   Total Edges: ${stats.edgeCount}`);
  console.log(`   Cache Size: ${stats.cacheSize}`);
  console.log();

  console.log("===== Examples Complete =====");
}

// For integration with game, export helper methods
module.exports = {
  runExamples,
};

// Run examples if this file is executed directly
if (require.main === module) {
  runExamples().catch((err) => {
    console.error("Error running examples:", err);
    process.exit(1);
  });
}
