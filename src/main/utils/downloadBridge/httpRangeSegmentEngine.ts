import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import http from 'node:http';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import path from 'node:path';
import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
  SegmentEngineStatus,
} from './mediaSegmentEngine';

/** 单段字节范围 */
interface ByteRange {
  /** 起始偏移 */
  offset: number;
  /** 字节长度 */
  length: number;
}

/** HTTP 分片任务 */
interface HttpRangeTask {
  /** 分片地址 */
  url: string;
  /** 输出目录 */
  dir: string;
  /** 输出文件名 */
  out: string;
  /** 请求头 */
  headers: Record<string, string>;
  /** 计划范围 */
  range?: ByteRange;
  /** 已写入字节 */
  received: number;
  /** 期望字节 */
  expected: number;
  /** 任务状态 */
  status: SegmentEngineStatus;
  /** 中断控制器 */
  controller: AbortController | null;
  /** 是否已移除 */
  removed: boolean;
}

/** 重定向状态码 */
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/**
 * 读取请求头中的字节范围
 * @param headers 请求头
 * @returns 字节范围
 */
const readRangeHeader = (
  headers: Record<string, string>,
): ByteRange | undefined => {
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'range') {
      continue;
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(value.trim());
    if (!match) {
      return undefined;
    }
    const offset = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isFinite(offset) || !Number.isFinite(end) || end < offset) {
      return undefined;
    }
    return { offset, length: end - offset + 1 };
  }
  return undefined;
};

/**
 * 复制请求头并移除原始 Range
 * @param headers 原始请求头
 * @returns 可安全复用的请求头
 */
const cloneHeaders = (
  headers: Record<string, string>,
): Record<string, string> => {
  const next: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'range') {
      next[name] = value;
    }
  }
  return next;
};

/**
 * 读取响应头中的数值
 * @param value 响应头
 * @returns 数值，非法时为 0
 */
const readNumber = (value: string | string[] | undefined): number => {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/**
 * 解析 Content-Range 起始偏移
 * @param value 响应头
 * @returns 起始偏移，非法时返回 null
 */
const parseContentRangeStart = (value: string | undefined): number | null => {
  if (!value) {
    return null;
  }
  const match = /^bytes\s+(\d+)-\d+\/(?:\d+|\*)$/i.exec(value.trim());
  return match ? Number(match[1]) : null;
};

/**
 * 发起一次 HTTP 请求
 * @param url 请求地址
 * @param headers 请求头
 * @param signal 中断信号
 * @returns 响应
 */
const requestOnce = (
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(
      url,
      { method: 'GET', headers, signal },
      resolve,
    );
    request.on('error', reject);
    request.end();
  });

/**
 * 发起请求并跟随重定向
 * @param url 请求地址
 * @param headers 请求头
 * @param signal 中断信号
 * @param redirects 已跟随次数
 * @returns 响应
 */
const requestFollow = async (
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
  redirects = 0,
): Promise<IncomingMessage> => {
  const response = await requestOnce(url, headers, signal);
  const status = response.statusCode ?? 0;
  const location = response.headers.location;
  if (!REDIRECT_STATUS.has(status) || !location) {
    return response;
  }
  response.resume();
  if (redirects >= 5) {
    throw new Error('分片请求重定向过多');
  }
  return requestFollow(new URL(location, url), headers, signal, redirects + 1);
};

/**
 * HTTP 分片下载引擎
 * 使用流式 HTTP + Range 传输，支持暂停、续传与取消
 */
export class HttpRangeSegmentEngine implements MediaSegmentEngine {
  /** 任务表 */
  readonly #tasks = new Map<string, HttpRangeTask>();
  /** 任务序号 */
  #sequence = 0;

  /**
   * 提交分片任务
   * @param params 提交参数
   * @returns 任务标识
   */
  addUri(params: SegmentAddParams): Promise<string> {
    this.#sequence += 1;
    const gid = `http-${this.#sequence}`;
    const range = readRangeHeader(params.headers);
    this.#tasks.set(gid, {
      url: params.url,
      dir: params.dir,
      out: params.out,
      headers: params.headers,
      ...(range ? { range } : {}),
      received: 0,
      expected: range?.length ?? 0,
      status: 'active',
      controller: null,
      removed: false,
    });
    void this.#run(gid);
    return Promise.resolve(gid);
  }

  /**
   * 查询分片状态
   * @param gid 任务标识
   * @returns 状态快照
   */
  tellStatus(gid: string): Promise<SegmentEngineSnapshot | null> {
    const task = this.#tasks.get(gid);
    if (!task) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      status: task.status,
      completedLength: task.received,
      totalLength: task.expected,
    });
  }

  /**
   * 暂停分片
   * @param gid 任务标识
   */
  pause(gid: string): Promise<void> {
    const task = this.#tasks.get(gid);
    if (task && task.status === 'active') {
      task.status = 'paused';
      task.controller?.abort();
      task.controller = null;
    }
    return Promise.resolve();
  }

  /**
   * 恢复分片，从已写入字节处续传
   * @param gid 任务标识
   */
  resume(gid: string): Promise<void> {
    const task = this.#tasks.get(gid);
    if (task && task.status === 'paused') {
      task.status = 'active';
      void this.#run(gid);
    }
    return Promise.resolve();
  }

  /**
   * 移除任务记录并保留已下载文件
   * @param gid 任务标识
   */
  remove(gid: string): Promise<void> {
    const task = this.#tasks.get(gid);
    if (task) {
      task.removed = true;
      task.controller?.abort();
      task.controller = null;
      this.#tasks.delete(gid);
    }
    return Promise.resolve();
  }

  /**
   * 执行一次传输
   * @param gid 任务标识
   */
  async #run(gid: string): Promise<void> {
    const task = this.#tasks.get(gid);
    if (!task || task.removed || task.status !== 'active') {
      return;
    }
    const controller = new AbortController();
    task.controller = controller;
    const filePath = path.join(task.dir, task.out);
    const start = task.range ? task.range.offset + task.received : task.received;
    const headers = cloneHeaders(task.headers);
    if (task.range) {
      const end = task.range.offset + task.range.length - 1;
      headers.Range = `bytes=${start}-${end}`;
    } else if (task.received > 0) {
      headers.Range = `bytes=${start}-`;
    }
    let handle: FileHandle | null = null;
    try {
      const response = await requestFollow(
        new URL(task.url),
        headers,
        controller.signal,
      );
      const status = response.statusCode ?? 0;
      if (status < 200 || status >= 300) {
        response.resume();
        throw new Error(`分片请求失败（${status}）`);
      }
      if (task.range && status !== 206) {
        if (task.received > 0) {
          response.resume();
          throw new Error('服务器未按 Range 返回分片');
        }
        const rangeStart = parseContentRangeStart(
          response.headers['content-range'],
        );
        if (rangeStart !== null && rangeStart !== start) {
          response.resume();
          throw new Error('分片响应范围不一致');
        }
      }
      if (!task.range && task.expected === 0) {
        task.expected = readNumber(response.headers['content-length']);
      }
      handle = await fs.open(filePath, task.received > 0 ? 'a' : 'w');
      for await (const chunk of response) {
        if (task.removed || task.status !== 'active') {
          break;
        }
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const remaining =
          task.expected > 0 ? task.expected - task.received : buffer.length;
        if (remaining <= 0) {
          break;
        }
        const data =
          buffer.length > remaining ? buffer.subarray(0, remaining) : buffer;
        await handle.write(data);
        task.received += data.byteLength;
        if (task.expected > 0 && task.received >= task.expected) {
          break;
        }
      }
      response.destroy();
      if (task.removed || task.status !== 'active') {
        return;
      }
      if (task.expected > 0 && task.received < task.expected) {
        throw new Error('分片响应提前结束');
      }
      task.status = 'complete';
    } catch {
      if (
        task.removed ||
        task.status !== 'active' ||
        controller.signal.aborted
      ) {
        return;
      }
      task.status = 'error';
    } finally {
      await handle?.close().catch(() => undefined);
      if (task.controller === controller) {
        task.controller = null;
      }
    }
  }
}
