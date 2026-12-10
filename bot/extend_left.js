function extend_left(row, col, prefixLength, rack, crossChecks, search) {
  const results = [];
  const prefix = [];

  function recurse(nextCol, available, state) {
    if (nextCol === col) {
      const remainingRack = rack.filter((_, index) => available & (1 << index));
      results.push([[...prefix], remainingRack]);
      return;
    }

    const crossLetters = crossChecks.get(`${row},${nextCol}`);
    search.forEachPlayableTile(rack, available, state, crossLetters, (tile, remaining, target) => {
      prefix.push(tile);
      recurse(nextCol + 1, remaining, target);
      prefix.pop();
    });
  }

  recurse(col - prefixLength, (1 << rack.length) - 1, search.dictionary.root);
  return results;
}

module.exports = { extend_left };
