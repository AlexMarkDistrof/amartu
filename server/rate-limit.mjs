export function createRateLimiter({ limit = 30, windowMs = 60_000, maxEntries = 10_000 } = {}) {
  const buckets = new Map();
  return (key, now = Date.now()) => {
    let bucket = buckets.get(key);
    if (bucket && bucket.resetAt <= now) {
      buckets.delete(key);
      bucket = undefined;
    }
    if (!bucket) {
      if (buckets.size >= maxEntries) {
        for (const [address, value] of buckets) {
          if (value.resetAt <= now) buckets.delete(address);
        }
        if (buckets.size >= maxEntries) return false;
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    return bucket.count <= limit;
  };
}
