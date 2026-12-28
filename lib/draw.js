// One single circle: everyone gives to the next, so nobody can draw themselves.
export function drawPairs(ids, random = Math.random) {
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.map((giver, i) => [giver, order[(i + 1) % order.length]]);
}
