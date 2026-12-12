// Buffers belong to one board. A new generation makes each synchronous
// traversal start empty without having to clear the whole ocean every time.
export function traversalBuffers() {
  const buffers = new WeakMap<
    readonly unknown[],
    ReturnType<typeof allocate>
  >();
  function allocate(n: number) {
    return {
      stamp: 0,
      seen: new Int32Array(n),
      prev: new Int32Array(n),
      queue: new Int32Array(n),
    };
  }
  return (tiles: readonly unknown[]) => {
    let b = buffers.get(tiles);
    if (!b || b.stamp === 0x7fffffff) {
      b = allocate(tiles.length);
      buffers.set(tiles, b);
    }
    b.stamp++;
    return b;
  };
}
