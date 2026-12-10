function createTileSearch(lexicon, alphabet, letters) {
  const dictionary = lexicon.dawg
    ? {
        root: lexicon.dawg.root,
        advance: (state, tile) => state[tile] ?? null,
        isTerminalState: (state) => state.$ === true,
      }
    : lexicon;
  const points = new Map(letters.map(({ letter, points }) => [letter, points]));
  const blankTransitions = new Map();
  const maxCachedStates = 10000;

  function getBlankTransitions(state, crossLetters) {
    if (!crossLetters && blankTransitions.has(state)) return blankTransitions.get(state);
    const transitions = [];
    for (const letter of crossLetters ?? alphabet) {
      const target = dictionary.advance(state, letter);
      if (target !== null) transitions.push([letter, target]);
    }
    if (!crossLetters && blankTransitions.size < maxCachedStates) {
      blankTransitions.set(state, transitions);
    }
    return transitions;
  }

  function forEachPlayableTile(rack, available, state, crossLetters, visit) {
    if (crossLetters?.length === 0) return;
    const seen = new Set();
    // Each bit marks one of the seven rack slots that can still be played.
    for (let index = 0; index < rack.length; index++) {
      const slot = 1 << index;
      if ((available & slot) === 0) continue;
      const tile = rack[index];
      const key = tile.isWild ? "*" : tile.letter;
      if (seen.has(key)) continue;
      seen.add(key);

      const remaining = available & ~slot;
      if (tile.isWild) {
        for (const [letter, target] of getBlankTransitions(state, crossLetters)) {
          visit({ ...tile, letter, points: points.get(letter) }, remaining, target);
        }
      } else if (!crossLetters || crossLetters.includes(tile.letter)) {
        const target = dictionary.advance(state, tile.letter);
        if (target !== null) visit(tile, remaining, target);
      }
    }
  }

  return { dictionary, forEachPlayableTile };
}

module.exports = { createTileSearch };
