// A small in-memory rate limiter: at most `max` actions per `windowMs` for each key.
export function createRateLimiter({ max, windowMs }) {
  const hits = new Map();

  // Forget keys that have been quiet, so the map does not grow forever.
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, times] of hits) {
      if (times[times.length - 1] < cutoff) hits.delete(key);
    }
  }, 60000).unref();

  // Returns 0 if the action is allowed, otherwise how many seconds to wait.
  return function check(key) {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((time) => time > now - windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return Math.ceil((recent[0] + windowMs - now) / 1000);
    }
    recent.push(now);
    hits.set(key, recent);
    return 0;
  };
}
