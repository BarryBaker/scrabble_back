const fs = require("node:fs");
const { gzipSync } = require("node:zlib");
const { expandHungarianWords } = require("./expand-hungarian");
const { getLanguage } = require("../src/languages");
const { magic, headerSize, characterBits } = require("../src/languages/binary-lexicon");

const { indexPath } = getLanguage("hu_HU").bot;

function buildIndex(words) {
  const states = [];
  const interned = new Map();
  const path = [{ terminal: false, edges: new Map() }];
  let previous = "";

  function encodeTransitions(edges) {
    return Array.from(edges, ([character, target]) =>
      ((target << characterBits) | character.charCodeAt(0)) >>> 0,
    );
  }

  // Sorted input lets us close each branch when its prefix changes. Merge
  // states with identical endings before encoding them into the index.
  function closeBranch(commonLength) {
    while (path.length > commonLength + 1) {
      const node = path.pop();
      const transitions = encodeTransitions(node.edges);
      const key = `${Number(node.terminal)}:${transitions.join(",")}`;
      let state = interned.get(key);
      if (state === undefined) {
        state = states.length;
        interned.set(key, state);
        states.push({ terminal: node.terminal, transitions });
      }
      path.at(-1).edges.set(previous[path.length - 1], state);
    }
  }

  for (const word of words) {
    if (word <= previous) throw new Error("Expected sorted, unique Hungarian words");
    let commonLength = 0;
    while (commonLength < previous.length && word[commonLength] === previous[commonLength]) {
      commonLength++;
    }
    closeBranch(commonLength);
    for (let i = commonLength; i < word.length; i++) {
      path.push({ terminal: false, edges: new Map() });
    }
    path.at(-1).terminal = true;
    previous = word;
  }
  closeBranch(0);
  states.push({
    terminal: false,
    transitions: encodeTransitions(path[0].edges),
  });

  // The header stores the state and word counts. Each state stores its
  // starting edge index plus a terminal bit, with a sentinel after the root.
  const edgeCount = states.reduce((sum, state) => sum + state.transitions.length, 0);
  const edgesStart = headerSize + (states.length + 1) * 4;
  const data = Buffer.alloc(edgesStart + edgeCount * 4);
  data.write(magic, 0, "ascii");
  data.writeUInt32LE(states.length, 4);
  data.writeUInt32LE(words.length, 8);
  let edgeIndex = 0;
  states.forEach(({ terminal, transitions }, state) => {
    data.writeUInt32LE(edgeIndex * 2 + Number(terminal), headerSize + state * 4);
    for (const transition of transitions) {
      data.writeUInt32LE(transition, edgesStart + edgeIndex++ * 4);
    }
  });
  data.writeUInt32LE(edgeIndex * 2, edgesStart - 4);
  return data;
}

async function main() {
  const words = await expandHungarianWords();
  if (!words.length) throw new Error("Hunspell accepted no Hungarian words");
  const data = gzipSync(buildIndex(words), { level: 9 });
  const temporary = `${indexPath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, data);
    fs.renameSync(temporary, indexPath);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  console.log(`Indexed ${words.length} Hungarian words in ${data.length} bytes.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
