import { createHash } from 'node:crypto';

const h = (key: string) => createHash('md5').update(key).digest().readUInt32BE(0);

function modulo(keys: string[], n: number) {
  return new Map(keys.map(k => [k, h(k) % n]));
}

function ring(keys: string[], nodes: string[], vnodes = 100) {
  const points = nodes.flatMap(n => Array.from({ length: vnodes }, (_, i) => ({ hash: h(`${n}#${i}`), node: n })))
    .sort((a, b) => a.hash - b.hash);
  const owner = (key: string) => {
    const kh = h(key);
    let lo = 0, hi = points.length;                 // binary search: first point >= key hash
    while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid].hash < kh) lo = mid + 1; else hi = mid; }
    return points[lo % points.length].node;          // wrap around the ring
  };
  return new Map(keys.map(k => [k, owner(k)]));
}

const moved = (a: Map<string, unknown>, b: Map<string, unknown>) => [...a].filter(([k, v]) => b.get(k) !== v).length;

const keys = Array.from({ length: 100_000 }, (_, i) => `customer:${i}`);
console.log('modulo 4 -> 5 shards, keys moved:', moved(modulo(keys, 4), modulo(keys, 5)));
const nodes = ['s1', 's2', 's3', 's4'];
console.log('ring   4 -> 5 shards, keys moved:', moved(ring(keys, nodes), ring(keys, [...nodes, 's5'])));
const perShard = (m: Map<string, string>) => Object.fromEntries(nodes.map(n => [n, [...m.values()].filter(v => v === n).length]));
console.log('keys per shard, 100 vnodes:', perShard(ring(keys, nodes, 100)));
console.log('keys per shard,   1 vnode :', perShard(ring(keys, nodes, 1)));
