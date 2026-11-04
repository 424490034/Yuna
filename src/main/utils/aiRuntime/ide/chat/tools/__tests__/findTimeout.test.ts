/**
 * find 语义检索超时测试：扫描墙钟预算触发后必须中止并返回不完整声明。
 */

jest.mock('../../../../../nodeServer/server/ideAsync/searchRgCore', () => {
  const actual = jest.requireActual('../../../../../nodeServer/server/ideAsync/searchRgCore');
  return { ...actual, runRgSearchStreaming: jest.fn() };
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { runFind } from '../findToolCore';
import {
  runRgSearchStreaming,
  type RgSearchRunStats,
} from '../../../../../nodeServer/server/ideAsync/searchRgCore';

/** 构造 rg 运行遥测 */
function makeStats(overrides: Partial<RgSearchRunStats> = {}): RgSearchRunStats {
  return {
    rgPath: 'rg',
    args: [],
    exitCode: 0,
    signal: null,
    firstLineMs: 0,
    elapsedMs: 1,
    linesRead: 0,
    filesScanned: 0,
    filesCapped: false,
    emitted: 0,
    hitCount: 0,
    truncated: false,
    aborted: false,
    ...overrides,
  };
}

/** 等待一个事件循环轮次，让作用域解析推进 */
function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('runFind · 扫描超时', () => {
  let root: string;

  beforeAll(() => {
    root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-find-timeout-')));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('20s 预算触发时中止扫描并显式声明结果不完整', async () => {
    const realSetTimeout = global.setTimeout;
    const captured: Array<() => void> = [];
    let aborted = false;
    jest.spyOn(global, 'setTimeout').mockImplementation(((
      callback: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === 20_000) {
        captured.push(() => callback(...args));
        return 0 as unknown as NodeJS.Timeout;
      }
      return realSetTimeout(callback, delay, ...args);
    }) as unknown as typeof setTimeout);
    jest.mocked(runRgSearchStreaming).mockImplementation((_input, _onEvent, signal) =>
      new Promise((resolve) => {
        const finish = (): void => {
          aborted = true;
          resolve({ stats: makeStats({ aborted: true, exitCode: null, signal: 'SIGTERM' }) });
        };
        if (!signal || signal.aborted) {
          finish();
          return;
        }
        signal.addEventListener('abort', finish, { once: true });
      }),
    );

    const pending = runFind({ root, query: 'orbit resonance calibration' });
    for (let i = 0; i < 200 && captured.length === 0; i += 1) {
      await tick();
    }
    const fireTimeout = captured[0];
    expect(fireTimeout).toBeDefined();
    fireTimeout?.();

    const outcome = await pending;
    expect(aborted).toBe(true);
    expect(outcome.stats.timedOut).toBe(true);
    expect(outcome.text).toContain('timed out');
    expect(outcome.text).toContain('not proof of absence');
  });
});
