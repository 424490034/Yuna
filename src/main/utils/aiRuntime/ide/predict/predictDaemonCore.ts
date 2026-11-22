/**
 * 本地预测 daemon 核心：基于 node:net 的 Unix 套接字/Windows 命名管道 JSONL 服务端。
 * 仅使用本地 N-gram 预测器，不启动子进程、不访问网络。
 */

import fs from 'node:fs';
import net from 'node:net';

import { createPredictDaemonHandler, makePredictError, runWithPredictTimeout } from './predictDaemonHandlerCore';
import { ingestPredictHistory } from './predictHistoryCore';
import type { PredictHistoryDaemonOptions, PredictHistoryIngestResult } from './predictHistoryTypes';
import { NgramPredictor } from './ngramPredictCore';
import type { NgramPredictorStats } from './ngramPredictTypes';
import { DEFAULT_MAX_LINE_BYTES, type PredictDaemonResponse } from './predictDaemonProtocol';
import {
  extractPredictLines,
  isPredictNamedPipe,
  parsePredictDaemonRequest,
  resolvePredictDaemonEndpoint,
} from './predictDaemonWire';
import { resolvePredictPolicy, type PredictEngine, type PredictPolicy } from './predictPolicyCore';

/** daemon 状态快照 */
export interface PredictDaemonStatus {
  /** 是否运行中 */
  running: boolean;
  /** 监听端点 */
  endpoint: string;
  /** 服务进程号 */
  pid: number;
  /** 策略是否启用 */
  enabled: boolean;
  /** 生效引擎 */
  method: PredictEngine;
  /** 当前连接数 */
  connections: number;
  /** 运行时长（毫秒） */
  uptimeMs: number;
  /** 预测器统计 */
  stats: NgramPredictorStats;
}

/** daemon 启动选项 */
export interface PredictDaemonOptions {
  /** 生效策略（缺省为默认关闭） */
  policy?: PredictPolicy;
  /** 预测器实例（缺省按策略创建） */
  predictor?: NgramPredictor;
  /** 监听端点（缺省按平台生成） */
  endpoint?: string;
  /** 单行字节上限 */
  maxLineBytes?: number;
  /** 可选历史增量来源（缺省不读取任何文件） */
  history?: PredictHistoryDaemonOptions;
  /** 时间源 */
  now?: () => number;
}

/** daemon 句柄 */
export interface PredictDaemon {
  /** 监听端点 */
  readonly endpoint: string;
  /** 服务进程号 */
  readonly pid: number;
  /** 读取当前状态 */
  status: () => PredictDaemonStatus;
  /** 停止服务并清理端点 */
  stop: () => Promise<void>;
}

/**
 * 启动本地预测 daemon。
 * @param options 启动选项
 * @returns daemon 句柄
 */
export async function startPredictDaemon(options: PredictDaemonOptions = {}): Promise<PredictDaemon> {
  /** 生效策略 */
  const policy = options.policy ?? resolvePredictPolicy();
  /** 本地预测器 */
  const predictor = options.predictor ?? new NgramPredictor({ enabled: policy.enabled });
  /** 监听端点 */
  const endpoint = options.endpoint ?? resolvePredictDaemonEndpoint();
  /** 单行字节上限 */
  const maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  /** 时间源 */
  const now = options.now ?? Date.now;
  /** 启动时刻 */
  const startedAt = now();
  /** 活动连接 */
  const sockets = new Set<net.Socket>();
  /** 是否运行中 */
  let running = true;
  /** 历史配置 */
  const historyOptions = options.history;
  /** 历史增量摄取器（仅策略启用且显式配置来源时存在） */
  const ingestHistory =
    historyOptions && policy.enabled
      ? (): PredictHistoryIngestResult => ingestPredictHistory({ ...historyOptions, predictor })
      : undefined;
  /** 请求处理器 */
  const handle = createPredictDaemonHandler({
    policy,
    predictor,
    now,
    startedAt,
    connectionCount: () => sockets.size,
    ingestHistory,
  });

  /**
   * 发送一行响应。
   * @param socket 目标连接
   * @param response 响应
   */
  const reply = (socket: net.Socket, response: PredictDaemonResponse): void => {
    if (!socket.destroyed) {
      socket.write(`${JSON.stringify(response)}\n`, 'utf8');
    }
  };

  /**
   * 处理一条完整请求行。
   * @param socket 目标连接
   * @param line 请求行
   */
  const onLine = (socket: net.Socket, line: string): void => {
    /** 请求解析结果 */
    const parsed = parsePredictDaemonRequest(line);
    if (!parsed.ok) {
      reply(socket, makePredictError(parsed.id, parsed.error));
      return;
    }
    void runWithPredictTimeout({
      task: handle(parsed.request),
      timeoutMs: policy.timeoutMs,
      onTimeout: () => makePredictError(parsed.request.id, 'request timed out', 'timeout'),
    }).then(
      (response) => reply(socket, response),
      (error: unknown) =>
        reply(
          socket,
          makePredictError(
            parsed.request.id,
            error instanceof Error ? error.message : String(error),
            'engine-error',
          ),
        ),
    );
  };

  /** 协议服务端 */
  const server = net.createServer((socket) => {
    sockets.add(socket);
    /** 未完成缓冲 */
    // 统一缓冲类型，避免分块拼接推断出 ArrayBuffer 差异
    let buffer: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      /** 完整行与剩余缓冲 */
      const { lines, rest } = extractPredictLines(buffer);
      buffer = rest;
      for (const lineBytes of lines) {
        if (lineBytes.length > maxLineBytes) {
          socket.end(
            `${JSON.stringify(makePredictError(null, `request line exceeded ${maxLineBytes} bytes`))}\n`,
            'utf8',
          );
          return;
        }
        onLine(socket, lineBytes.toString('utf8').replace(/\r$/, ''));
      }
      if (buffer.length > maxLineBytes) {
        socket.end(
          `${JSON.stringify(makePredictError(null, `request line exceeded ${maxLineBytes} bytes`))}\n`,
          'utf8',
        );
      }
    });
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });

  if (!isPredictNamedPipe(endpoint)) {
    try {
      fs.rmSync(endpoint, { force: true });
    } catch {
      // info 陈旧端点清理失败时交由 listen 报错
    }
  }

  await new Promise<void>((resolve, reject) => {
    /** 监听失败处理 */
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      reject(error);
    };
    /** 监听成功处理 */
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(endpoint);
  });

  return {
    endpoint,
    pid: process.pid,
    status: () => ({
      running,
      endpoint,
      pid: process.pid,
      enabled: policy.enabled,
      method: policy.method,
      connections: sockets.size,
      uptimeMs: now() - startedAt,
      stats: predictor.getStats(),
    }),
    stop: async () => {
      if (!running) {
        return;
      }
      running = false;
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (!isPredictNamedPipe(endpoint)) {
        try {
          fs.rmSync(endpoint, { force: true });
        } catch {
          // info 端点已不存在时忽略
        }
      }
      if (policy.enabled) {
        predictor.persist();
      }
    },
  };
}
