import Redis from 'ioredis';
import { logger } from '../utils/logger';

/**
 * Cache layer.
 *
 * Uses Redis when REDIS_URL is set, otherwise an in-process memory store with TTLs.
 * Both implement the same interface, so the rest of the app does not care which one is live.
 * Cache failures are logged and treated as a miss: the database stays the source of truth.
 */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  delByPrefix(prefix: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryStore implements CacheStore {
  private store = new Map<string, { value: string; expiresAt: number }>();

  async get(key: string) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number) {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string) {
    this.store.delete(key);
  }

  async delByPrefix(prefix: string) {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  async clear() {
    this.store.clear();
  }
}

class RedisStore implements CacheStore {
  constructor(private client: Redis) {}

  async get(key: string) {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number) {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async del(key: string) {
    await this.client.del(key);
  }

  async delByPrefix(prefix: string) {
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length) await this.client.del(...keys);
    } while (cursor !== '0');
  }

  async clear() {
    await this.client.flushdb();
  }
}

let store: CacheStore = new MemoryStore();
let redisClient: Redis | null = null;

export async function initCache(redisUrl?: string): Promise<void> {
  if (!redisUrl) {
    logger.info('Cache: using in-memory store (set REDIS_URL to use Redis)');
    return;
  }
  try {
    redisClient = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
    redisClient.on('error', (err) => logger.error('Redis error:', err.message));
    await redisClient.connect();
    store = new RedisStore(redisClient);
    logger.info('Cache: connected to Redis');
  } catch (err) {
    logger.error('Cache: could not connect to Redis, falling back to memory:', (err as Error).message);
    redisClient?.disconnect();
    redisClient = null;
    store = new MemoryStore();
  }
}

export async function closeCache(): Promise<void> {
  if (redisClient) await redisClient.quit();
}

export const cache = {
  async getJSON<T>(key: string): Promise<T | null> {
    try {
      const raw = await store.get(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch (err) {
      logger.error('Cache get failed:', (err as Error).message);
      return null;
    }
  },

  async setJSON(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await store.set(key, JSON.stringify(value), ttlSeconds);
    } catch (err) {
      logger.error('Cache set failed:', (err as Error).message);
    }
  },

  async del(...keys: string[]): Promise<void> {
    try {
      await Promise.all(keys.map((k) => store.del(k)));
    } catch (err) {
      logger.error('Cache del failed:', (err as Error).message);
    }
  },

  async delByPrefix(prefix: string): Promise<void> {
    try {
      await store.delByPrefix(prefix);
    } catch (err) {
      logger.error('Cache delByPrefix failed:', (err as Error).message);
    }
  },

  /** Cache-aside helper: return the cached value, or compute, store and return it. */
  async wrap<T>(key: string, ttlSeconds: number, compute: () => Promise<T>): Promise<{ data: T; hit: boolean }> {
    const cached = await cache.getJSON<T>(key);
    if (cached !== null) return { data: cached, hit: true };
    const data = await compute();
    await cache.setJSON(key, data, ttlSeconds);
    return { data, hit: false };
  },

  async clear(): Promise<void> {
    await store.clear();
  },
};

/** Cache key builders, kept in one place so invalidation stays consistent. */
export const cacheKeys = {
  eventListPrefix: 'events:list:',
  eventList: (queryHash: string) => `events:list:${queryHash}`,
  event: (id: string) => `events:item:${id}`,
  analyticsPrefix: (creatorId: string) => `analytics:${creatorId}:`,
  analyticsOverview: (creatorId: string) => `analytics:${creatorId}:overview`,
  analyticsEvent: (creatorId: string, eventId: string) => `analytics:${creatorId}:event:${eventId}`,
  ticketQr: (ticketId: string) => `qr:${ticketId}`,
};
