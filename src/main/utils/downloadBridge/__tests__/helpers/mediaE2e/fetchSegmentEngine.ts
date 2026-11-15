import fs from 'node:fs';
import path from 'node:path';
import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
  SegmentEngineStatus,
} from '../../../mediaSegmentEngine';

/** Range 请求范围 */
interface RangeRequest {
  /** 起始偏移 */
  start: number;
  /** 结束偏移 */
  end: number;
}

/** 单个分片任务 */
interface FetchTask {
  /** 分片地址 */
  url: string;
  /** 输出目录 */
  dir: string;
  /** 输出文件名 */
  out: string;
  /** 原始请求头 */
  headers: Record<string, string>;
  /** 计划字节范围 */
  originRange?: RangeRequest;
  /** 已接收字节 */
  received: number;
  /** 期望总字节 */
  expected: number;
  /** 状态 */
  status: SegmentEngineStatus;
  /** 当前中断控制器 */
  controller: AbortController | null;
  /** 已接收数据块 */
  chunks: Buffer[];
  /** 是否已移除 */
  removed: boolean;
}

/**
 * 读取请求头中的单段 Range
 * @param headers 请求头
 * @returns 起止偏移，缺省时返回 undefined
 */
const readRangeHeader = (
  headers: Record<string, string>,
): RangeRequest | undefined => {
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'range') {
      continue;
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(value.trim());
    if (match) {
      return { start: Number(match[1]), end: Number(match[2]) };
    }
  }
  return undefined;
};

/**
 * 真实 HTTP 分片引擎（仅用于本地 E2E）
 * 通过 fetch + Range + AbortController 传输，支持暂停、恢复与取消
 */
export class FetchSegmentEngine implements MediaSegmentEngine {
  /** 任务表 */
  #tasks = new Map<string, FetchTask>();
  /** 序号 */
  #seq = 0;

  /**
   * 提交分片任务并立即开始传输
   * @param params 提交参数
   * @returns 任务标识
   */
  addUri(params: SegmentAddParams): Promise<string> {
    this.#seq += 1;
    const gid = `fetch-${this.#seq}`;
    const originRange = readRangeHeader(params.headers);
    this.#tasks.set(gid, {
      url: params.url,
      dir: params.dir,
      out: params.out,
      headers: params.headers,
      ...(originRange ? { originRange } : {}),
      received: 0,
      expected: originRange ? originRange.end - originRange.start + 1 : 0,
      status: 'active',
      controller: null,
      chunks: [],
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
   * 恢复分片，从已接收字节处续传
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
   * 移除分片任务，保留已完成输出文件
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
   * 停止全部任务，供测试收尾
   */
  stop(): void {
    for (const task of this.#tasks.values()) {
      task.removed = true;
      task.controller?.abort();
      task.controller = null;
    }
    this.#tasks.clear();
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
    const origin = task.originRange;
    const start = origin ? origin.start + task.received : task.received;
    const end = origin ? origin.end : undefined;
    const headers: Record<string, string> = { ...task.headers };
    if (end !== undefined) {
      headers.range = `bytes=${start}-${end}`;
    } else if (task.received > 0) {
      headers.range = `bytes=${start}-`;
    } else {
      delete headers.range;
    }
    try {
      const response = await fetch(task.url, {
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`分片请求失败（${response.status}）`);
      }
      if (!origin) {
        const declared = Number(response.headers.get('content-length') ?? 0);
        if (declared > 0) {
          task.expected = task.received + declared;
        }
      }
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('分片响应为空');
      }
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        if (chunk.value && chunk.value.byteLength > 0) {
          task.chunks.push(Buffer.from(chunk.value));
          task.received += chunk.value.byteLength;
        }
      }
      if (task.removed || task.status !== 'active') {
        return;
      }
      await fs.promises.writeFile(
        path.join(task.dir, task.out),
        Buffer.concat(task.chunks),
      );
      task.chunks = [];
      task.status = 'complete';
    } catch {
      if (task.removed || task.status !== 'active' || controller.signal.aborted) {
        return;
      }
      task.status = 'error';
      task.chunks = [];
    } finally {
      if (task.controller === controller) {
        task.controller = null;
      }
    }
  }
}
