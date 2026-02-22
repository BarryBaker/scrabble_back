const fs = require("fs");
const readline = require("readline");
const { checkWordWithHunspell } = require("./hunspell");

(async () => {
  const inputPath = "wordlist_full.txt";
  const outputPath = "wordlist_valid.txt";

  const inStream = fs.createReadStream(inputPath, { encoding: "utf8" });
  const rl = readline.createInterface({ input: inStream, crlfDelay: Infinity });
  const outStream = fs.createWriteStream(outputPath, {
    flags: "w",
    encoding: "utf8",
  });

  for await (const rawLine of rl) {
    const word = rawLine.trim();
    if (!word) continue;
    try {
      // console.log(word);
      const ok = await checkWordWithHunspell(word.toLowerCase(), "en_GB");
      // console.log(ok);

      if (ok) outStream.write(word + "\n");
    } catch (err) {
      console.error("check error:", word, err);
    }
  }

  outStream.end();
  console.log("Finished. Valid words written to", outputPath);
})();
