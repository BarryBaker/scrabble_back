const { hu_HU: tiles } = require("./tiles");

const vowel = /[AEIOUÁÉÍÓÖŐÚÜŰ]/iu;
const consonantTiles = tiles
  .map(({ letter }) => letter)
  .filter((letter) => letter && !vowel.test(letter));
const maxPairLength = 2 * Math.max(...consonantTiles.map((tile) => tile.length));

function maxTileCount(spelling) {
  const counts = Array(spelling.length + 1).fill(-Infinity);
  counts[0] = 0;
  for (let start = 0; start < spelling.length; start++) {
    for (const tile of consonantTiles) {
      if (spelling.startsWith(tile, start)) {
        const end = start + tile.length;
        counts[end] = Math.max(counts[end], counts[start] + 1);
      }
    }
  }
  return counts[spelling.length];
}

const blockedSpellings = new Set();
for (const first of consonantTiles) {
  for (const second of consonantTiles) {
    const spelling = first + second;
    if (maxTileCount(spelling) === 2) blockedSpellings.add(spelling);
  }
}

function isAllowedHungarianWord(spelling, tileCount) {
  if (tileCount !== undefined) return tileCount !== 2 || vowel.test(spelling);

  // The index stores spellings. Keep one if it can also use three or more
  // tiles and let the move validator check the tiles actually played.
  return spelling.length > maxPairLength || !blockedSpellings.has(spelling.toUpperCase());
}

module.exports = { isAllowedHungarianWord };
