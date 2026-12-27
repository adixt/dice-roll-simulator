export function findDetachedIslands(surface, anchors, size) {
  const visited = new Uint8Array(surface.length);
  const queue = new Int32Array(surface.length);

  function visit(index, end) {
    if (!visited[index] && surface[index] > 0) {
      visited[index] = 1;
      queue[end++] = index;
    }
    return end;
  }

  function expand(end) {
    for (let head = 0; head < end; head++) {
      const index = queue[head];
      const x = index % size;
      if (x > 0) end = visit(index - 1, end);
      if (x + 1 < size) end = visit(index + 1, end);
      if (index >= size) end = visit(index - size, end);
      if (index + size < surface.length) end = visit(index + size, end);
    }
    return end;
  }

  let end = 0;
  for (let i = 0; i < anchors.length; i++) {
    if (anchors[i]) end = visit(i, end);
  }
  expand(end);

  const islands = [];
  for (let i = 0; i < surface.length; i++) {
    if (visit(i, 0)) islands.push(queue.slice(0, expand(1)));
  }
  return islands;
}

export function demoRingDistance(x, z) {
  return Math.abs(Math.hypot(x / 3.1, z / 2.2) - 1);
}
