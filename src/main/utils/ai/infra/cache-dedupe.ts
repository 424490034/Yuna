export interface DedupeCacheOptions {
  ttlMs?: number;
  maxSize?: number;
  onEvict?: (key: string, value: unknown) => void;
}

export interface DedupeCacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface DedupeCache<T = unknown> {
  check(key: string): boolean;
  peek(key: string): T | undefined;
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  has(key: string): boolean;
  delete(key: string): boolean;
  clear(): void;
  size: number;
}

export function createDedupeCache<T = unknown>(options?: DedupeCacheOptions): DedupeCache<T> {
  const ttlMs = options?.ttlMs ?? 60000;
  const maxSize = options?.maxSize ?? 1000;
  const onEvict = options?.onEvict;

  const cache = new Map<string, DedupeCacheEntry<T>>();
  let size = 0;

  function evictIfNeeded(): void {
    if (cache.size >= maxSize) {
      const firstKey = cache.keys().next().value;
      if (firstKey !== undefined) {
        const entry = cache.get(firstKey);
        cache.delete(firstKey);
        size--;
        if (entry && onEvict) {
          onEvict(firstKey, entry.value);
        }
      }
    }
  }

  function cleanup(): void {
    const now = Date.now();
    const keysToDelete: string[] = [];

    for (const [key, entry] of cache) {
      if (entry.expiresAt < now) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      const entry = cache.get(key);
      cache.delete(key);
      size--;
      if (entry && onEvict) {
        onEvict(key, entry.value);
      }
    }
  }

  return {
    get size() {
      cleanup();
      return size;
    },

    check(key: string): boolean {
      cleanup();
      const entry = cache.get(key);
      if (!entry) {
        return false;
      }
      if (entry.expiresAt < Date.now()) {
        cache.delete(key);
        size--;
        return false;
      }
      entry.expiresAt = Date.now() + ttlMs;
      return true;
    },

    peek(key: string): T | undefined {
      cleanup();
      const entry = cache.get(key);
      if (!entry) {
        return undefined;
      }
      if (entry.expiresAt < Date.now()) {
        cache.delete(key);
        size--;
        return undefined;
      }
      return entry.value;
    },

    get(key: string): T | undefined {
      return this.peek(key);
    },

    set(key: string, value: T): void {
      cleanup();
      evictIfNeeded();

      const existing = cache.get(key);
      if (existing) {
        existing.value = value;
        existing.expiresAt = Date.now() + ttlMs;
      } else {
        cache.set(key, {
          value,
          expiresAt: Date.now() + ttlMs,
        });
        size++;
      }
    },

    has(key: string): boolean {
      return this.check(key) === true;
    },

    delete(key: string): boolean {
      const existed = cache.delete(key);
      if (existed) {
        size--;
      }
      return existed;
    },

    clear(): void {
      cache.clear();
      size = 0;
    },
  };
}

export function createRequestDedupeCache(): DedupeCache<Promise<unknown>> {
  const pending = new Map<string, Promise<unknown>>();

  return {
    get size() {
      return pending.size;
    },

    check(key: string): boolean {
      return pending.has(key);
    },

    peek(key: string): Promise<unknown> | undefined {
      return pending.get(key);
    },

    get(key: string): Promise<unknown> | undefined {
      return pending.get(key);
    },

    set(key: string, value: Promise<unknown>): void {
      pending.set(key, value);
      value.then(() => {
        pending.delete(key);
      }).catch(() => {
        pending.delete(key);
      });
    },

    has(key: string): boolean {
      return pending.has(key);
    },

    delete(key: string): boolean {
      return pending.delete(key);
    },

    clear(): void {
      pending.clear();
    },
  };
}
