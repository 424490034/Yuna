/**
 * LocalLlmProcessTree 定向测试。
 *
 * 使用真实 node 子进程与孙进程验证 Windows 作业对象终止、自然退出释放、崩溃遗留清理、
 * 注入端口调用顺序、spawn 失败关闭句柄与独立进程树终止。
 *
 * @jest-environment node
 */

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import {
  LocalLlmProcessTree,
  isLocalLlmProcessAlive,
  terminateLocalLlmProcessTree,
  type LocalLlmJobPort,
} from '../LocalLlmProcessTree';

jest.setTimeout(30000);

// 用例中启动、需要兜底清理的进程 pid
const trackedPids: number[] = [];

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 轮询直到条件成立或超时
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await sleep(15);
  }
  throw new Error('waitFor timed out');
}

// 读取流中的第一行非空文本
function readFirstLine(stream: Readable): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = createInterface({ input: stream, crlfDelay: Infinity });
    const timer = setTimeout(() => {
      reader.close();
      reject(new Error('first line timeout'));
    }, 5000);
    reader.once('line', (line) => {
      if (line.trim().length === 0) {
        return;
      }
      clearTimeout(timer);
      reader.removeAllListeners('close');
      reader.close();
      resolve(line);
    });
    reader.once('close', () => {
      clearTimeout(timer);
      reject(new Error('stream closed before first line'));
    });
  });
}

// 构造启动“父进程 + 常驻孙进程”的脚本
function buildTreeScript(input: { parentExitDelayMs?: number } = {}): string {
  return [
    "const { spawn } = require('node:child_process');",
    "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });",
    "process.stdout.write(JSON.stringify({ grandchildPid: grandchild.pid }) + '\\n');",
    input.parentExitDelayMs === undefined
      ? 'setInterval(() => {}, 1000);'
      : `setTimeout(() => process.exit(5), ${input.parentExitDelayMs});`,
  ].join(' ');
}

// 终止用例遗留进程
function killTrackedPids(): void {
  for (const pid of trackedPids.splice(0)) {
    if (isLocalLlmProcessAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // 进程已经退出
      }
    }
  }
}

afterEach(() => {
  killTrackedPids();
});

describe('LocalLlmProcessTree 真实进程树', () => {
  it('Windows 作业对象终止子进程与孙进程并释放句柄，重复终止安全', async () => {
    const tree = await LocalLlmProcessTree.start({
      command: process.execPath,
      args: ['-e', buildTreeScript()],
      cwd: process.cwd(),
      env: process.env,
    });
    trackedPids.push(tree.pid);
    expect(tree.isAlive()).toBe(true);
    const line = await readFirstLine(tree.stdout as Readable);
    const parsed = JSON.parse(line) as { grandchildPid: number };
    trackedPids.push(parsed.grandchildPid);
    const grandchildPid = parsed.grandchildPid;
    await waitFor(() => isLocalLlmProcessAlive(grandchildPid));
    expect(isLocalLlmProcessAlive(tree.pid)).toBe(true);
    expect(isLocalLlmProcessAlive(grandchildPid)).toBe(true);

    await tree.terminate();
    expect(isLocalLlmProcessAlive(tree.pid)).toBe(false);
    expect(isLocalLlmProcessAlive(grandchildPid)).toBe(false);
    expect(tree.isAlive()).toBe(false);
    expect(tree.released).toBe(true);

    await expect(tree.terminate()).resolves.toBeUndefined();
    await expect(tree.release()).resolves.toBeUndefined();
    expect(tree.released).toBe(true);
  });

  it('子进程自然退出后 release 释放句柄且重复调用安全', async () => {
    const tree = await LocalLlmProcessTree.start({
      command: process.execPath,
      args: ['-e', 'setTimeout(() => process.exit(7), 40)'],
      cwd: process.cwd(),
      env: process.env,
    });
    trackedPids.push(tree.pid);
    const exitInfo = await tree.exited;
    expect(exitInfo.code).toBe(7);
    expect(tree.isAlive()).toBe(false);
    await tree.release();
    expect(tree.released).toBe(true);
    await expect(tree.release()).resolves.toBeUndefined();
  });

  it('子进程崩溃后遗留的孙进程在 release 时被终止', async () => {
    const tree = await LocalLlmProcessTree.start({
      command: process.execPath,
      args: ['-e', buildTreeScript({ parentExitDelayMs: 80 })],
      cwd: process.cwd(),
      env: process.env,
    });
    trackedPids.push(tree.pid);
    const line = await readFirstLine(tree.stdout as Readable);
    const parsed = JSON.parse(line) as { grandchildPid: number };
    trackedPids.push(parsed.grandchildPid);
    const exitInfo = await tree.exited;
    expect(exitInfo.code).toBe(5);
    expect(isLocalLlmProcessAlive(tree.pid)).toBe(false);
    await tree.release();
    expect(tree.released).toBe(true);
    expect(isLocalLlmProcessAlive(parsed.grandchildPid)).toBe(false);
  });

  it('作业对象不可用时回退到系统 taskkill/进程组终止整棵树', async () => {
    const tree = await LocalLlmProcessTree.start(
      {
        command: process.execPath,
        args: ['-e', buildTreeScript()],
        cwd: process.cwd(),
        env: process.env,
      },
      { createJob: async () => null, terminateTimeoutMs: 3000 },
    );
    trackedPids.push(tree.pid);
    const line = await readFirstLine(tree.stdout as Readable);
    const parsed = JSON.parse(line) as { grandchildPid: number };
    trackedPids.push(parsed.grandchildPid);
    await waitFor(() => isLocalLlmProcessAlive(parsed.grandchildPid));
    await tree.terminate();
    expect(isLocalLlmProcessAlive(tree.pid)).toBe(false);
    expect(isLocalLlmProcessAlive(parsed.grandchildPid)).toBe(false);
    expect(tree.released).toBe(true);
  });

  it('注入作业对象端口验证 assign/terminate/close 调用顺序与幂等释放', async () => {
    let assignedPid = 0;
    let terminateCalls = 0;
    let closeCalls = 0;
    const jobPort: LocalLlmJobPort = {
      assign(pid: number): void {
        assignedPid = pid;
      },
      terminate(): void {
        terminateCalls += 1;
        if (assignedPid > 0) {
          try {
            process.kill(assignedPid, 'SIGKILL');
          } catch {
            // 进程已经退出
          }
        }
      },
      activeProcessCount(): number {
        return assignedPid > 0 && isLocalLlmProcessAlive(assignedPid) ? 1 : 0;
      },
      close(): void {
        closeCalls += 1;
      },
    };
    const tree = await LocalLlmProcessTree.start(
      {
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
        cwd: process.cwd(),
        env: process.env,
      },
      { createJob: async () => jobPort, terminateTimeoutMs: 2000, pollIntervalMs: 10 },
    );
    trackedPids.push(tree.pid);
    expect(assignedPid).toBe(tree.pid);
    await tree.terminate();
    expect(terminateCalls).toBe(1);
    expect(closeCalls).toBe(1);
    expect(tree.released).toBe(true);
    await tree.terminate();
    await tree.release();
    expect(closeCalls).toBe(1);
  });

  it('spawn 失败时关闭已经创建的作业句柄并抛出错误', async () => {
    let closeCalls = 0;
    const jobPort: LocalLlmJobPort = {
      assign: () => undefined,
      terminate: () => undefined,
      activeProcessCount: () => 0,
      close: () => {
        closeCalls += 1;
      },
    };
    await expect(
      LocalLlmProcessTree.start(
        {
          command: `${process.cwd()}/__local_llm_missing_executable__`,
          args: [],
          cwd: process.cwd(),
          env: process.env,
        },
        { createJob: async () => jobPort },
      ),
    ).rejects.toThrow();
    expect(closeCalls).toBe(1);
  });
});

describe('terminateLocalLlmProcessTree', () => {
  it('终止不受当前进程树管理的独立进程并确认退出', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    const pid = child.pid as number;
    trackedPids.push(pid);
    await waitFor(() => isLocalLlmProcessAlive(pid));
    const terminated = await terminateLocalLlmProcessTree({ pid, timeoutMs: 3000 });
    expect(terminated).toBe(true);
    await waitFor(() => !isLocalLlmProcessAlive(pid));
    expect(isLocalLlmProcessAlive(pid)).toBe(false);
  });

  it('pid 已经不存在时直接返回 true', async () => {
    const exited = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
    const pid = await new Promise<number>((resolve, reject) => {
      if (exited.pid === undefined) {
        reject(new Error('pid missing'));
        return;
      }
      exited.once('exit', () => resolve(exited.pid as number));
    });
    const terminated = await terminateLocalLlmProcessTree({ pid, timeoutMs: 500 });
    expect(terminated).toBe(true);
  });
});
