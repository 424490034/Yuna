import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

import type { PythonCellFrame } from './pythonResultCore';
import { PYTHON_WORKER_SOURCE } from './pythonWorkerSource';
import type { EvalKernelOptions } from './evalTypes';

// Python 内核启动选项
export interface PythonKernelOptions extends EvalKernelOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  pythonPath?: string;
  interpreterCandidates?: string[];
}

// 工作进程发送结果
export type PythonWorkerReply =
  | { kind: 'frame'; frame: PythonCellFrame }
  | { kind: 'failed'; error: Error };

// 工作进程连接控制面
export interface PythonWorkerConnection {
  send: (cellId: string, code: string) => Promise<PythonWorkerReply>;
  terminate: () => void;
  isAlive: () => boolean;
}

// 默认解释器候选顺序
const DEFAULT_INTERPRETER_CANDIDATES = ['python3', 'python'];

// 子进程对象类型
type PythonChild = ChildProcessWithoutNullStreams;

// 等待中的请求回调
interface PendingRequest {
  id: string;
  resolve: (reply: PythonWorkerReply) => void;
}

// 启动单个解释器并等待 spawn 成功
function spawnInterpreter(command: string, options: PythonKernelOptions): Promise<PythonChild> {
  return new Promise<PythonChild>((resolve, reject) => {
    // 以无 shell 的方式启动解释器，避免命令注入
    const child = spawn(command, ['-u', '-c', PYTHON_WORKER_SOURCE], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env, PYTHONIOENCODING: 'utf-8' },
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    // spawn 成功后移除错误监听并返回子进程
    const onSpawn = (): void => {
      child.removeListener('error', onError);
      resolve(child);
    };
    // 启动失败时返回错误
    const onError = (error: Error): void => {
      child.removeListener('spawn', onSpawn);
      reject(error);
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

// 依次尝试候选解释器直到成功
async function spawnWorker(options: PythonKernelOptions): Promise<PythonChild> {
  if (options.pythonPath) {
    return spawnInterpreter(options.pythonPath, options);
  }
  const candidates = options.interpreterCandidates ?? DEFAULT_INTERPRETER_CANDIDATES;
  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      return await spawnInterpreter(candidate, options);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('未找到可用的 Python 解释器');
}

// 创建持久 Python 工作进程连接
export async function createPythonWorker(
  options: PythonKernelOptions,
): Promise<PythonWorkerConnection> {
  const child = await spawnWorker(options);
  let dead = false;
  let stderrTail = '';
  let pending: PendingRequest | null = null;
  let buffer = '';

  // 结束等待中的请求并返回错误
  const failPending = (error: Error): void => {
    if (!pending) {
      return;
    }
    const current = pending;
    pending = null;
    current.resolve({ kind: 'failed', error });
  };

  // 构造进程退出错误并唤醒等待方
  const handleExit = (code: number | null): void => {
    dead = true;
    const tail = stderrTail.length > 0 ? `: ${stderrTail}` : '';
    const error = new Error(`Python 进程已退出 (code=${code ?? 'null'})${tail}`);
    error.name = 'PythonProcessError';
    failPending(error);
  };

  // 解析标准输出中的 JSONL 帧
  const handleStdout = (chunk: string): void => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (line.length === 0) {
        continue;
      }
      let frame: PythonCellFrame;
      try {
        frame = JSON.parse(line) as PythonCellFrame;
      } catch {
        continue;
      }
      if (pending && frame.type === 'result' && frame.id === pending.id) {
        const current = pending;
        pending = null;
        current.resolve({ kind: 'frame', frame });
      }
    }
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', handleStdout);
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-4000);
  });
  child.on('error', (error: Error) => {
    dead = true;
    failPending(error);
  });
  child.on('exit', handleExit);

  // 发送一个单元格并等待结果
  const send = (cellId: string, code: string): Promise<PythonWorkerReply> => {
    if (dead) {
      return Promise.resolve({
        kind: 'failed',
        error: new Error('Python 进程不可用'),
      });
    }
    return new Promise<PythonWorkerReply>((resolve) => {
      pending = { id: cellId, resolve };
      const line = `${JSON.stringify({ id: cellId, code })}\n`;
      child.stdin.write(line, (error) => {
        if (error) {
          failPending(error);
        }
      });
    });
  };

  // 终止子进程并释放标准输入
  const terminate = (): void => {
    if (dead) {
      return;
    }
    dead = true;
    child.stdin.end();
    child.kill();
    failPending(new Error('Python 进程已终止'));
  };

  // 报告连接是否可用
  const isAlive = (): boolean => !dead;

  return { send, terminate, isAlive };
}
