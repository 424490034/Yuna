/**
 * Python 沙箱测试：假子进程下的运行、关闭态、代码校验与超时。
 * @jest-environment node
 */
import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { PythonRunResult } from '../pythonSandbox';
import { formatRun, resolvePythonSandboxPaths, runInSandbox, runPythonTool } from '../pythonSandbox';
import { DEFAULT_PYTHON_SETTINGS } from '../../../../shared/localLlm/python';

// 构造假子进程
function fakeChild(onStdin?: (code: string) => string) {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter & { setEncoding: jest.Mock };
    stderr: EventEmitter & { setEncoding: jest.Mock };
    stdin: EventEmitter & { end: jest.Mock; write?: unknown };
    kill: jest.Mock;
  };
  child.stdout = Object.assign(new EventEmitter(), { setEncoding: jest.fn() });
  child.stderr = Object.assign(new EventEmitter(), { setEncoding: jest.fn() });
  child.stdin = Object.assign(new EventEmitter(), {
    end: jest.fn((payload: string) => {
      if (!onStdin) return;
      child.stdout.emit('data', onStdin(JSON.parse(payload).code));
      setImmediate(() => child.emit('close', 0));
    }),
  });
  child.kill = jest.fn();
  return child;
}

// 路径固定
const paths = () =>
  resolvePythonSandboxPaths({
    appPath: path.sep,
    packaged: false,
    execPath: 'electron',
    pyodideDir: '/pyodide',
  });

describe('pythonSandbox', () => {
  it('解析开发态沙箱路径', () => {
    const resolved = paths();
    expect(resolved.execPath).toBe('electron');
    expect(resolved.runner).toContain(path.join('resources', 'local-llm', 'python-sandbox', 'runner.cjs'));
    expect(resolved.pyodideDir).toBe('/pyodide');
  });

  it('运行成功返回 stdout 与最后值', async () => {
    const spawn: jest.Mock = jest.fn(() =>
      fakeChild((code) =>
        `${JSON.stringify({
          ok: true,
          sandbox: true,
          stdout: `ran ${code}\n`,
          stderr: '',
          result: '42',
        })}\n`,
      ),
    );
    const result = await runInSandbox('print(1)', 5000, paths(), spawn);
    expect(result.ok).toBe(true);
    expect(result.stdout).toContain('ran print(1)');
    expect(formatRun(result)).toContain('[last value] 42');
    const opts = (spawn.mock.calls[0] as unknown as [string, string[], { env: NodeJS.ProcessEnv }])[2];
    expect(opts.env.ELECTRON_RUN_AS_NODE).toBe('1');
  });

  it('关闭时拒绝；空代码与超长代码报错', async () => {
    const off = await runPythonTool('run_python', { code: 'print(1)' }, {
      paths,
      settings: () => ({ ...DEFAULT_PYTHON_SETTINGS, enabled: false }),
    });
    expect(off).toMatchObject({ isError: true });
    const empty = await runPythonTool('run_python', { code: ' ' }, {
      paths,
      settings: () => ({ ...DEFAULT_PYTHON_SETTINGS, enabled: true }),
    });
    expect(empty?.isError).toBe(true);
    const long = await runPythonTool('run_python', { code: 'x'.repeat(100_001) }, {
      paths,
      settings: () => ({ ...DEFAULT_PYTHON_SETTINGS, enabled: true }),
    });
    expect(long?.text).toContain('characters');
    expect(runPythonTool('other', {}, undefined)).toBeNull();
  });

  it('超时杀进程并报 timedOut', async () => {
    const child = fakeChild();
    // kill 之后模拟进程退出
    child.kill = jest.fn(() => {
      setImmediate(() => child.emit('close', null));
    }) as never;
    const spawn = jest.fn(() => child) as never;
    const result: PythonRunResult = await runInSandbox('while True: pass', 50, paths(), spawn);
    expect(result.timedOut).toBe(true);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });
});
