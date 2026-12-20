/**
 * @jest-environment node
 */
let mockRootContext: unknown;

jest.mock('../dshSessionCompat', () => ({
  getDshBoundRootContext: () => mockRootContext,
}));

import { tryRunDshHostProcess } from '../dshHostProcess';

interface CapturedJobSpec {
  kind: string;
  label: string;
  run(job: {
    id: string;
    append(text: string, options?: { channel?: 'stdout' | 'stderr' }): void;
    updateProgress(line: string): void;
  }): unknown;
  output?: Array<{ channel?: string; read(from: number): { text: string; nextOffset: number; lossy: boolean } }>;
}

function makeHarness(options: { failCommand?: boolean; timeoutExit?: boolean } = {}) {
  let jobSpec: CapturedJobSpec | undefined;
  const removed: string[] = [];
  let terminated = false;
  const stdoutReader = {
    readFrom(fromByte: number) {
      return fromByte === 0
        ? { text: 'build ok\n', nextOffset: 9, lossy: false }
        : { text: '', nextOffset: fromByte, lossy: false };
    },
  };
  const emptyReader = {
    readFrom(fromByte: number) {
      return { text: '', nextOffset: fromByte, lossy: false };
    },
  };
  const subprocess = {
    resolveExecutable: jest.fn(async (command: string) => options.failCommand ? Promise.reject(new Error('missing')) : `C:/tools/${command}.exe`),
    spawn: jest.fn((spec: { signal?: AbortSignal }) => {
      const done = new Promise<{ exitCode: number | null; signal: string | null }>((resolve) => {
        if (options.timeoutExit) {
          spec.signal?.addEventListener('abort', () => {
            terminated = true;
            setTimeout(() => resolve({ exitCode: null, signal: 'SIGTERM' }), 0);
          }, { once: true });
        } else {
          setTimeout(() => resolve({ exitCode: 0, signal: null }), 5);
        }
      });
      return {
        collected: { stdout: stdoutReader, stderr: emptyReader },
        done,
        terminate: () => {
          terminated = true;
        },
        waitForExit: async () => true,
      };
    }),
  };
  const jobs = {
    start: jest.fn((spec: CapturedJobSpec) => {
      jobSpec = spec;
      spec.run({
        id: 'tool-1',
        append: () => undefined,
        updateProgress: () => undefined,
      });
      return 'tool-1';
    }),
    wait: jest.fn(async () => ({ status: 'completed' })),
    remove: jest.fn((id: string) => {
      removed.push(id);
    }),
  };
  mockRootContext = { subprocess, jobs };
  return {
    subprocess,
    jobs,
    removed,
    get jobSpec() { return jobSpec; },
    get terminated() { return terminated; },
  };
}

afterEach(() => {
  mockRootContext = undefined;
});

describe('dshHostProcess', () => {
  it('通过官方 subprocess 执行并登记到 jobs，按输出保留器返回尾部', async () => {
    const harness = makeHarness();
    const result = await tryRunDshHostProcess({
      kind: 'tool',
      label: 'build plugin',
      command: 'tool',
      args: ['--check'],
      cwd: 'D:/workspace',
    });
    expect(result).toMatchObject({
      jobId: 'tool-1',
      exitCode: 0,
      stdout: 'build ok\n',
      stderr: '',
      timedOut: false,
      aborted: false,
    });
    expect(harness.jobs.start).toHaveBeenCalledWith(expect.objectContaining({ kind: 'tool', label: 'build plugin' }));
    expect(harness.subprocess.spawn).toHaveBeenCalledWith(expect.objectContaining({
      argv: ['C:\\tools\\tool.exe', '--check'],
      cwd: 'D:/workspace',
    }));
    expect(harness.jobSpec?.output?.[0]?.read(0).text).toBe('build ok\n');
    expect(harness.removed).toEqual(['tool-1']);
  });

  it('超时通过 deadline 信号终止官方 subprocess 并返回 timedOut', async () => {
    const harness = makeHarness({ timeoutExit: true });
    const result = await tryRunDshHostProcess({
      kind: 'tool',
      label: 'slow',
      command: 'tool',
      cwd: 'D:/workspace',
      timeoutMs: 5,
    });
    expect(result).toMatchObject({
      exitCode: null,
      signal: 'SIGTERM',
      timedOut: true,
    });
    expect(harness.terminated).toBe(true);
  });

  it('官方服务或命令解析不可用时返回 null，由宿主旧执行器回落', async () => {
    mockRootContext = undefined;
    await expect(tryRunDshHostProcess({
      kind: 'tool',
      label: 'missing runtime',
      command: 'tool',
      cwd: 'D:/workspace',
    })).resolves.toBeNull();

    makeHarness({ failCommand: true });
    await expect(tryRunDshHostProcess({
      kind: 'tool',
      label: 'missing command',
      command: 'tool',
      cwd: 'D:/workspace',
    })).resolves.toBeNull();
  });
});
