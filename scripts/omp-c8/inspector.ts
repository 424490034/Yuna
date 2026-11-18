/** 主进程 Inspector 客户端：连接 Node 调试端口并在主进程内采样事件循环延迟。 */
import { sleep } from '../omp-baseline/runtime';

/** 采样间隔（毫秒）。 */
export const LOOP_SAMPLE_INTERVAL_MS = 10;

/** 主进程事件循环采样摘要。 */
export interface LoopLagSummary {
  /** 采样点数量 */
  samples: number;
  /** 采样窗口时长（毫秒） */
  windowMs: number;
  /** 原始间隔 p50（毫秒） */
  p50Ms: number;
  /** 原始间隔 p95（毫秒） */
  p95Ms: number;
  /** 原始间隔最大值（毫秒） */
  maxMs: number;
  /** 扣除采样间隔后的阻塞 p50（毫秒） */
  lagP50Ms: number;
  /** 扣除采样间隔后的阻塞 p95（毫秒） */
  lagP95Ms: number;
  /** 扣除采样间隔后的阻塞最大值（毫秒） */
  lagMaxMs: number;
}

/** 最小 Inspector 客户端。 */
export interface InspectorClient {
  /** 求值并返回 JSON 反序列化结果 */
  evaluate: <T>(expression: string) => Promise<T>;
  /** 关闭连接 */
  close: () => void;
}

/** 判断未知值是否为普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 连接主进程 Inspector，等待目标就绪。 */
export async function connectInspector(port: number, maxMs = 20_000): Promise<InspectorClient> {
  const deadline = Date.now() + maxMs;
  let targetUrl = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(3000),
      });
      const list = (await response.json()) as unknown;
      if (Array.isArray(list)) {
        const target = list.find(
          (entry) =>
            isRecord(entry) &&
            typeof entry.webSocketDebuggerUrl === 'string' &&
            entry.webSocketDebuggerUrl,
        );
        if (isRecord(target) && typeof target.webSocketDebuggerUrl === 'string') {
          targetUrl = target.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // 调试端口尚未就绪，继续轮询。
    }
    await sleep(500);
  }
  if (!targetUrl) {
    throw new Error(`未找到主进程 Inspector 目标: ${port}`);
  }
  const ws = new WebSocket(targetUrl);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('主进程 Inspector 连接失败'));
  });
  let sequence = 0;
  const pending = new Map<number, (message: unknown) => void>();
  ws.onmessage = (event) => {
    let message: unknown;
    try {
      message = JSON.parse(String(event.data)) as unknown;
    } catch {
      return;
    }
    if (!isRecord(message) || typeof message.id !== 'number') {
      return;
    }
    pending.get(message.id)?.(message);
  };
  const evaluate = <T>(expression: string): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Inspector evaluate 超时: ${expression.slice(0, 60)}`));
      }, 30_000);
      pending.set(id, (message) => {
        clearTimeout(timer);
        if (!isRecord(message)) {
          reject(new Error('Inspector 返回非对象'));
          return;
        }
        if (message.error) {
          reject(new Error(JSON.stringify(message.error)));
          return;
        }
        const result = isRecord(message.result) ? message.result : {};
        if (result.exceptionDetails) {
          reject(new Error(JSON.stringify(result.exceptionDetails).slice(0, 300)));
          return;
        }
        const remote = isRecord(result.result) ? result.result : {};
        const value = remote.value;
        if (typeof value !== 'string') {
          resolve(value as T);
          return;
        }
        try {
          resolve(JSON.parse(value) as T);
        } catch {
          resolve(value as T);
        }
      });
      ws.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true, awaitPromise: true },
        }),
      );
    });
  return {
    evaluate,
    close: () => {
      try {
        ws.close();
      } catch {
        // 连接已关闭时忽略。
      }
    },
  };
}

/** 主进程内安装采样器（重复安装会重置上一轮采样）。 */
export async function installLoopSampler(client: InspectorClient): Promise<void> {
  const expression = `(() => {
    if (globalThis.__ompC8Loop && globalThis.__ompC8Loop.timer) {
      clearInterval(globalThis.__ompC8Loop.timer);
    }
    const state = { samples: [], last: Date.now(), startedAt: Date.now(), timer: null };
    state.timer = setInterval(() => {
      const now = Date.now();
      state.samples.push(now - state.last);
      state.last = now;
      if (state.samples.length > 200000) {
        state.samples.splice(0, 100000);
      }
    }, ${LOOP_SAMPLE_INTERVAL_MS});
    globalThis.__ompC8Loop = state;
    return 'ok';
  })()`;
  const result = await client.evaluate<string>(expression);
  if (result !== 'ok') {
    throw new Error('主进程事件循环采样器安装失败');
  }
}

/** 重置采样窗口（清空样本并重置起点）。 */
export async function resetLoopSampler(client: InspectorClient): Promise<void> {
  const result = await client.evaluate<string>(`(() => {
    const state = globalThis.__ompC8Loop;
    if (!state) {
      return 'missing';
    }
    state.samples = [];
    state.last = Date.now();
    state.startedAt = Date.now();
    return 'ok';
  })()`);
  if (result !== 'ok') {
    throw new Error('主进程事件循环采样器未安装');
  }
}

/** 读取采样结果并计算分位（读数后清空样本）。 */
export async function readLoopLag(client: InspectorClient): Promise<LoopLagSummary> {
  const summary = await client.evaluate<Omit<LoopLagSummary, 'lagP50Ms' | 'lagP95Ms' | 'lagMaxMs'> & {
    lagP50Ms: number;
    lagP95Ms: number;
    lagMaxMs: number;
  }>(`(() => {
    const state = globalThis.__ompC8Loop;
    if (!state) {
      return JSON.stringify({ samples: 0, windowMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, lagP50Ms: 0, lagP95Ms: 0, lagMaxMs: 0 });
    }
    const values = state.samples.slice().sort((a, b) => a - b);
    const lag = values.map((value) => Math.max(0, value - ${LOOP_SAMPLE_INTERVAL_MS}));
    const pick = (list, ratio) => {
      if (!list.length) return 0;
      const index = Math.min(list.length - 1, Math.max(0, Math.ceil(list.length * ratio) - 1));
      return list[index];
    };
    const out = {
      samples: values.length,
      windowMs: Date.now() - state.startedAt,
      p50Ms: pick(values, 0.5),
      p95Ms: pick(values, 0.95),
      maxMs: values.length ? values[values.length - 1] : 0,
      lagP50Ms: pick(lag, 0.5),
      lagP95Ms: pick(lag, 0.95),
      lagMaxMs: lag.length ? lag[lag.length - 1] : 0,
    };
    state.samples = [];
    state.last = Date.now();
    state.startedAt = Date.now();
    return JSON.stringify(out);
  })()`);
  return summary;
}
