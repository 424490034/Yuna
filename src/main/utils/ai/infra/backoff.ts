export type BackoffStrategy = 'none' | 'exponential' | 'linear' | 'fibonacci';

export interface BackoffOptions {
  strategy?: BackoffStrategy;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: number;
  multiplier?: number;
}

export interface BackoffState {
  attempt: number;
  currentDelayMs: number;
  reset: () => void;
  next: () => number;
}

const DEFAULT_OPTIONS: Required<BackoffOptions> = {
  strategy: 'exponential',
  baseDelayMs: 100,
  maxDelayMs: 30000,
  jitter: 0.1,
  multiplier: 2,
};

export function createBackoff(options?: BackoffOptions): BackoffState {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  let attempt = 0;
  let currentDelayMs = opts.baseDelayMs;

  return {
    get attempt() {
      return attempt;
    },
    get currentDelayMs() {
      return currentDelayMs;
    },
    reset() {
      attempt = 0;
      currentDelayMs = opts.baseDelayMs;
    },
    next() {
      const delay = currentDelayMs;

      switch (opts.strategy) {
        case 'exponential':
          currentDelayMs = Math.min(
            currentDelayMs * opts.multiplier,
            opts.maxDelayMs,
          );
          break;
        case 'linear':
          currentDelayMs = Math.min(
            currentDelayMs + opts.baseDelayMs,
            opts.maxDelayMs,
          );
          break;
        case 'fibonacci': {
          const prev = attempt > 0 ? opts.baseDelayMs * fibonacci(attempt) : opts.baseDelayMs;
          currentDelayMs = Math.min(prev, opts.maxDelayMs);
          break;
        }
        case 'none':
        default:
          currentDelayMs = opts.baseDelayMs;
      }

      if (opts.jitter > 0) {
        const jitterAmount = delay * opts.jitter;
        return Math.max(0, Math.floor(delay + (Math.random() * 2 - 1) * jitterAmount));
      }

      attempt++;
      return delay;
    },
  };
}

function fibonacci(n: number): number {
  if (n <= 1) return 1;
  let a = 1, b = 1;
  for (let i = 2; i <= n; i++) {
    const temp = a + b;
    a = b;
    b = temp;
  }
  return b;
}

export function calculateBackoffDelay(
  attempt: number,
  options?: BackoffOptions,
): number {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  let delay: number;

  switch (opts.strategy) {
    case 'exponential':
      delay = opts.baseDelayMs * Math.pow(opts.multiplier, attempt);
      break;
    case 'linear':
      delay = opts.baseDelayMs * (attempt + 1);
      break;
    case 'fibonacci':
      delay = opts.baseDelayMs * fibonacci(attempt);
      break;
    case 'none':
    default:
      delay = opts.baseDelayMs;
  }

  delay = Math.min(delay, opts.maxDelayMs);

  if (opts.jitter > 0) {
    const jitterAmount = delay * opts.jitter;
    delay = delay + (Math.random() * 2 - 1) * jitterAmount;
  }

  return Math.max(0, Math.floor(delay));
}

export class ExponentialBackoff {
  private attempt = 0;
  private baseDelayMs: number;
  private maxDelayMs: number;
  private jitter: number;
  private multiplier: number;

  constructor(options?: BackoffOptions) {
    this.baseDelayMs = options?.baseDelayMs ?? 100;
    this.maxDelayMs = options?.maxDelayMs ?? 30000;
    this.jitter = options?.jitter ?? 0.1;
    this.multiplier = options?.multiplier ?? 2;
  }

  next(): number {
    const delay = this.calculateDelay(this.attempt);
    this.attempt++;
    return delay;
  }

  reset(): void {
    this.attempt = 0;
  }

  private calculateDelay(attempt: number): number {
    let delay = this.baseDelayMs * Math.pow(this.multiplier, attempt);
    delay = Math.min(delay, this.maxDelayMs);

    if (this.jitter > 0) {
      const jitterAmount = delay * this.jitter;
      delay = delay + (Math.random() * 2 - 1) * jitterAmount;
    }

    return Math.max(0, Math.floor(delay));
  }

  getAttempts(): number {
    return this.attempt;
  }
}

export class LinearBackoff {
  private attempt = 0;
  private baseDelayMs: number;
  private maxDelayMs: number;
  private jitter: number;

  constructor(options?: BackoffOptions) {
    this.baseDelayMs = options?.baseDelayMs ?? 100;
    this.maxDelayMs = options?.maxDelayMs ?? 30000;
    this.jitter = options?.jitter ?? 0.1;
  }

  next(): number {
    const delay = this.calculateDelay(this.attempt);
    this.attempt++;
    return delay;
  }

  reset(): void {
    this.attempt = 0;
  }

  private calculateDelay(attempt: number): number {
    let delay = this.baseDelayMs * (attempt + 1);
    delay = Math.min(delay, this.maxDelayMs);

    if (this.jitter > 0) {
      const jitterAmount = delay * this.jitter;
      delay = delay + (Math.random() * 2 - 1) * jitterAmount;
    }

    return Math.max(0, Math.floor(delay));
  }

  getAttempts(): number {
    return this.attempt;
  }
}
