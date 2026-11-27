/**
 * High-performance In-Memory TTL LRU Cache
 */
class MemoryCache {
  constructor(maxItems = 1000, defaultTtlSeconds = 600) {
    this.maxItems = maxItems;
    this.defaultTtl = defaultTtlSeconds * 1000;
    this.cache = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    const entry = this.cache.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (Date.now() > entry.expiry) {
      this.cache.delete(key);
      this.misses++;
      return null;
    }
    // Refresh position for LRU
    this.cache.delete(key);
    this.cache.set(key, entry);
    this.hits++;
    return entry.value;
  }

  set(key, value, ttlSeconds) {
    if (this.cache.size >= this.maxItems) {
      // Evict oldest entry
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    const ttl = (ttlSeconds !== undefined ? ttlSeconds * 1000 : this.defaultTtl);
    this.cache.set(key, {
      value,
      expiry: Date.now() + ttl
    });
    return value;
  }

  has(key) {
    const val = this.get(key);
    return val !== null;
  }

  delete(key) {
    return this.cache.delete(key);
  }

  clear() {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  stats() {
    return {
      size: this.cache.size,
      maxItems: this.maxItems,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.hits + this.misses > 0 
        ? ((this.hits / (this.hits + this.misses)) * 100).toFixed(1) + '%' 
        : '0%'
    };
  }
}

const defaultCache = new MemoryCache(2000, 900); // 15 min default TTL
module.exports = { MemoryCache, cache: defaultCache };
