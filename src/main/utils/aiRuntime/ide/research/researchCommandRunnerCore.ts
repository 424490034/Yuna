/**
 * Research 命令运行器：真实 child_process 执行、超时终止、取消信号与逐流字节截断。
 */

import { spawn } from 'node:child_process';

import type { ResearchCommandOutcome, ResearchCommandRequest, ResearchCommandRunner } from './researchExecutionTypes';

/** 单个输出流的累积状态 */
interface OutputCollector {
  /** 已收集文本 */
  text: string;
  /** 已收集字节数 */
  bytes: number;
  /** 是否发生截断 */
  truncated: boolean;
}

/**
 * 创建输出流累积器。
 * @returns 空累积器
 */
function createCollector(): OutputCollector {
  return { text: '', bytes: 0, truncated: false };
}

/**
 * 将数据块追加到累积器并遵守字节上限。
 * @param collector 累积器
 * @param chunk 数据块
 * @param limit 字节上限
 */
function appendChunk(collector: OutputCollector, chunk: Buffer, limit: number): void {
  /** 剩余可写字节 */
  const remaining = limit - collector.bytes;
  if (remaining <= 0) {
    collector.truncated = true;
    return;
  }
  /** 本次可写片段 */
  const slice = chunk.subarray(0, remaining);
  collector.text += slice.toString('utf8');
  collector.bytes += slice.length;
  if (chunk.length > remaining) {
    collector.truncated = true;
  }
}

/**
 * 创建真实子进程运行器。
 * @returns 命令运行器
 */
export function createResearchCommandRunner(): ResearchCommandRunner {
  return (request: ResearchCommandRequest) =>
    new Promise<ResearchCommandOutcome>((resolve) => {
      /** 标准输出累积器 */
      const stdout = createCollector();
      /** 标准错误累积器 */
      const stderr = createCollector();
      /** 是否已结算 */
      let settled = false;
      /** 是否超时 */
      let timedOut = false;
      /** 启动或运行错误 */
      let spawnError: string | null = null;
      /** 子进程 */
      const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      /** 结算函数 */
      const finalize = (exitCode: number | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onAbort);
        resolve({
          exitCode,
          stdout: stdout.text,
          stderr: stderr.text,
          timedOut,
          outputTruncated: stdout.truncated || stderr.truncated,
          error: spawnError,
        });
      };
      /** 取消处理 */
      const onAbort = (): void => {
        child.kill();
      };
      /** 超时定时器 */
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, request.timeoutMs);
      request.signal?.addEventListener('abort', onAbort, { once: true });
      // info 信号可能已在注册前触发
      if (request.signal?.aborted) {
        child.kill();
      }
      child.stdout?.on('data', (chunk: Buffer) => appendChunk(stdout, chunk, request.maxOutputBytes));
      child.stderr?.on('data', (chunk: Buffer) => appendChunk(stderr, chunk, request.maxOutputBytes));
      child.on('error', (error: Error) => {
        spawnError = error.message;
        finalize(null);
      });
      child.on('close', (code: number | null) => {
        finalize(code);
      });
    });
}
