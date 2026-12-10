const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const boardSize = require("../initialBoard").length;
const { letters_hu_HU } = require("../letters");
const { isAllowedHungarianWord } = require("../hungarian-word-rules");

const dictionary = path.resolve(__dirname, "../hunspell_dictionaries/hu_HU");
// Longer affixed forms dominate the output. Keep all base words that fit the
// board and prioritize shorter forms when expanding the affix rules.
const maxDirectTiles = 10;
const maxStackedTiles = 7;
const tiles = letters_hu_HU.map(({ letter }) => letter.toLowerCase());
const singleTiles = new Set(tiles.filter((tile) => tile.length === 1));
const doubleTiles = new Set(tiles.filter((tile) => tile.length === 2));

function fromBytes(value) {
  return Buffer.from(value, "latin1").toString("utf8");
}

function readAffixes() {
  const aliases = [""];
  const prefixes = new Map();
  const suffixes = new Map();
  const lines = fs.readFileSync(`${dictionary}.aff`, "latin1").split(/\r?\n/);
  let aliasCount = null;

  // This dictionary uses one-byte flags even though its spellings are UTF-8.
  for (const line of lines) {
    if (/^(FLAG|COMPLEXPREFIXES)(?:\s|$)/.test(line)) {
      throw new Error(`Unsupported Hungarian affix directive: ${line}`);
    }
    if (!/^(AF|PFX|SFX)[ \t]/.test(line)) continue;

    const [kind, flag, stripField, addField, condition] = line.split(/[ \t]+/, 5);
    if (kind === "AF") {
      if (aliasCount === null) aliasCount = Number(flag);
      else aliases.push(flag);
      continue;
    }

    const prefix = kind === "PFX";
    const groups = prefix ? prefixes : suffixes;
    if (condition === undefined) {
      groups.set(flag, { cross: stripField === "Y", matches: new Map() });
      continue;
    }

    const [addition, continuation = "0"] = addField.split("/");
    const strip = stripField === "0" ? "" : fromBytes(stripField);
    const group = groups.get(flag);
    const key = `${strip}:${condition}`;
    if (!group.matches.has(key)) {
      // Unlike JavaScript regexes, Hunspell treats '-' as literal in brackets.
      const pattern = fromBytes(condition).replace(/\[[^\]]+\]/g, (set) =>
        set.replaceAll("-", "\\-"),
      );
      const test = condition === "."
        ? null
        : new RegExp(prefix ? `^${pattern}` : `${pattern}$`, "u");
      group.matches.set(key, { strip, test, additions: [] });
    }
    const spelling = addition === "0" ? "" : fromBytes(addition);
    const lowercase = spelling.toLowerCase();
    const withoutBoundary = prefix ? lowercase.slice(0, -1) : lowercase.slice(1);
    group.matches.get(key).additions.push({
      spelling,
      continuation: Number(continuation),
      minTiles: Math.min(minTileCount(lowercase), minTileCount(withoutBoundary) + 1),
    });
  }

  if (aliases.length !== aliasCount + 1) {
    throw new Error("Hungarian affix aliases did not match their declared count");
  }

  for (const group of [...prefixes.values(), ...suffixes.values()]) {
    for (const { additions } of group.matches.values()) {
      additions.sort((first, second) => first.minTiles - second.minTiles);
    }
  }

  return aliases.map((flags) => ({
    prefixes: Array.from(flags, (flag) => prefixes.get(flag)).filter(Boolean),
    suffixes: Array.from(flags, (flag) => suffixes.get(flag)).filter(Boolean),
  }));
}

function minTileCount(word) {
  let twoBack = Infinity;
  let oneBack = 0;
  for (let index = 0; index < word.length; index++) {
    const single = singleTiles.has(word[index]) ? oneBack + 1 : Infinity;
    const double = index > 0 && doubleTiles.has(word.slice(index - 1, index + 1))
      ? twoBack + 1
      : Infinity;
    twoBack = oneBack;
    oneBack = Math.min(single, double);
  }
  return oneBack;
}

function* applyAffixes(word, groups, prefix, { crossOnly = false, maxTiles } = {}) {
  if (!groups.length) return;
  const tileBudgets = maxTiles === undefined ? null : new Map();
  for (const group of groups) {
    if (crossOnly && !group.cross) continue;
    for (const { strip, test, additions } of group.matches.values()) {
      if (strip && !(prefix ? word.startsWith(strip) : word.endsWith(strip))) continue;
      if (test && !test.test(word)) continue;

      const stem = prefix
        ? word.slice(strip.length)
        : word.slice(0, word.length - strip.length);
      let tileBudget = Infinity;
      if (tileBudgets) {
        if (!tileBudgets.has(strip)) {
          const lowercase = stem.toLowerCase();
          const withoutBoundary = prefix ? lowercase.slice(1) : lowercase.slice(0, -1);
          // A digraph may straddle the join, so credit its stem letter here.
          const minStem = Math.min(minTileCount(lowercase), minTileCount(withoutBoundary));
          tileBudgets.set(strip, maxTiles - minStem);
        }
        tileBudget = tileBudgets.get(strip);
      }

      for (const { spelling, continuation, minTiles } of additions) {
        if (minTiles > tileBudget) break;
        yield {
          word: prefix ? spelling + stem : stem + spelling,
          continuation,
          cross: group.cross,
        };
      }
    }
  }
}

function addCandidate(candidates, word, maxTiles = boardSize) {
  const spelling = word.normalize("NFC").toLowerCase();
  if (spelling.length < 2 || spelling.length > maxTiles * 2) return;
  if (spelling.length === 2 && !(singleTiles.has(spelling[0]) && singleTiles.has(spelling[1]))) {
    return;
  }
  if (minTileCount(spelling) <= maxTiles) candidates.add(spelling);
}

function addPrefixedCandidates(candidates, word, groups, crossOnly = false) {
  const maxTiles = crossOnly ? maxStackedTiles : maxDirectTiles;
  for (const form of applyAffixes(word, groups, true, { crossOnly, maxTiles })) {
    addCandidate(candidates, form.word, maxTiles);
  }
}

function collectCandidates(root, alias, aliases) {
  const candidates = new Set();
  addCandidate(candidates, root);
  addPrefixedCandidates(candidates, root, alias.prefixes);

  for (const first of applyAffixes(root, alias.suffixes, false)) {
    const continuation = aliases[first.continuation];
    addCandidate(candidates, first.word, maxDirectTiles);
    if (first.cross && first.word.length <= maxStackedTiles * 2) {
      addPrefixedCandidates(candidates, first.word, alias.prefixes, true);
      addPrefixedCandidates(candidates, first.word, continuation.prefixes, true);
    }

    for (const second of applyAffixes(first.word, continuation.suffixes, false, {
      maxTiles: maxStackedTiles,
    })) {
      addCandidate(candidates, second.word, maxStackedTiles);
      if (first.cross && second.cross && second.word.length <= maxStackedTiles * 2) {
        addPrefixedCandidates(candidates, second.word, alias.prefixes, true);
        addPrefixedCandidates(candidates, second.word, continuation.prefixes, true);
        addPrefixedCandidates(candidates, second.word, aliases[second.continuation].prefixes, true);
      }
    }
  }

  return candidates;
}

function* candidateBatches(aliases) {
  const entries = fs.readFileSync(`${dictionary}.dic`, "utf8").split(/\r?\n/).slice(1);
  for (const line of entries) {
    if (!line) continue;
    const [entry] = line.split("\t", 1);
    const [root, alias = "0"] = entry.split("/");
    const candidates = collectCandidates(root, aliases[Number(alias)], aliases);
    if (candidates.size) yield `${Array.from(candidates).join("\n")}\n`;
  }
}

async function runHunspell(options, batches, receiveLine) {
  const hunspell = spawn("hunspell", ["-i", "UTF-8", "-d", dictionary, ...options], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const finished = new Promise((resolve, reject) => {
    hunspell.once("error", reject);
    hunspell.once("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Hunspell word validation failed (${signal || code})`));
    });
  });
  const words = createInterface({ input: hunspell.stdout, crlfDelay: Infinity });
  const readWords = async () => {
    for await (const word of words) receiveLine(word);
  };

  await Promise.all([
    finished,
    pipeline(Readable.from(batches), hunspell.stdin),
    readWords(),
  ]);
}

async function expandHungarianWords() {
  const accepted = new Set();
  await runHunspell(["-G", "-l"], candidateBatches(readAffixes()), (word) => {
    accepted.add(word.toUpperCase());
  });
  return filterGameWords(Array.from(accepted).sort());
}

function* spellingBatches(words) {
  const batchSize = 1024;
  for (let index = 0; index < words.length; index += batchSize) {
    yield `${words.slice(index, index + batchSize).join("\n").toLowerCase()}\n`;
  }
}

async function filterGameWords(words) {
  // The fast -G pass avoids computing suggestions for rejected candidates.
  // Match the server's spell-check results, which accept '*' and '+' only.
  const playable = [];
  let index = 0;
  let correct = false;
  await runHunspell(["-a"], spellingBatches(words), (line) => {
    if (line.startsWith("@(#)")) return;
    if (line) {
      correct ||= line.startsWith("*") || line.startsWith("+");
    } else {
      if (correct && isAllowedHungarianWord(words[index])) playable.push(words[index]);
      index++;
      correct = false;
    }
  });
  if (index !== words.length || !playable.length) {
    throw new Error("Hunspell did not validate the Hungarian word list");
  }
  return playable;
}

module.exports = { expandHungarianWords };
