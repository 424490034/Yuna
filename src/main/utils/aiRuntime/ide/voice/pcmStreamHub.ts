/**
 * 本地 TTS 连续 PCM 流中枢
 *
 * 口径：
 * - 合成端按分片写入，播放端通过 IPC 广播订阅后按到达顺序连续播放；
 * - 无订阅者时合成端回退既有 WAV 播放，不产生孤儿流；
 * - 开始新流先发送 stop，避免上一段残留队列叠加。
 * - 订阅方为渲染窗口（webContents），走 IPC 推送而非 HTTP 长连接，
 *   避免每个窗口常驻 SSE 占用 Chromium 同口径 6 连接上限导致其他接口饿死。
 */

import type { PcmStreamFrame } from '../../../../../shared/ide/pcmStream';

/** PCM 流客户端（由 SSE 处理器适配） */
export interface PcmStreamClient {
  /** 写入一帧；返回 false 表示接收端缓冲已满 */
  write(frame: PcmStreamFrame): boolean | void;
  /** 关闭连接 */
  close(): void;
  /** 缓冲排空后 resolve（缺省视为立即可继续） */
  drained?(): Promise<void>;
}

/** 当前订阅者 */
const clients = new Set<PcmStreamClient>();

/** 最近一次广播是否遇到接收端背压 */
let backpressured = false;

/** 是否存在订阅者（SSE 客户端或 IPC 窗口订阅任一存在即为真） */
export function hasPcmStreamClient(): boolean {
  return clients.size > 0 || sendersByContentsId.size > 0;
}

/** 当前订阅者数量（诊断/测试，含两类订阅者） */
export function getPcmStreamClientCount(): number {
  return clients.size + sendersByContentsId.size;
}

/** 订阅 PCM 流（返回取消订阅函数） */
export function subscribePcmStream(client: PcmStreamClient): () => void {
  clients.add(client);
  return () => {
    clients.delete(client);
  };
}

/** 渲染窗口发送器：按 webContents 推送一帧 */
export type PcmStreamSender = (frame: PcmStreamFrame) => void;

/** 按 webContents 订阅的发送器集合（IPC 推送通道） */
const sendersByContentsId = new Map<number, PcmStreamSender>();

/**
 * 注册一个渲染窗口订阅 PCM 流（幂等：同一窗口重复注册覆盖旧发送器）
 * @param webContentsId 订阅窗口的 webContents id
 * @param send 帧发送器（通常为 webContents.send 的封装）
 * @returns 取消订阅函数
 */
export function attachPcmStreamSender(
  webContentsId: number,
  send: PcmStreamSender,
): () => void {
  sendersByContentsId.set(webContentsId, send);
  return () => {
    // info 仅当仍是同一发送器时移除，避免新旧连接竞争误删
    if (sendersByContentsId.get(webContentsId) === send) {
      sendersByContentsId.delete(webContentsId);
    }
  };
}

/** 解除一个渲染窗口的 PCM 流订阅 */
export function detachPcmStreamSender(webContentsId: number): void {
  sendersByContentsId.delete(webContentsId);
}

/** 向所有已注册的渲染窗口推送一帧（单窗口发送失败仅移除该窗口） */
function broadcastToSenders(frame: PcmStreamFrame): void {
  for (const [contentsId, send] of [...sendersByContentsId]) {
    try {
      send(frame);
    } catch {
      // info 窗口已销毁/发送失败：移除该订阅，避免后续重复失败
      sendersByContentsId.delete(contentsId);
    }
  }
}


/** 广播一帧（单个客户端写入失败时剔除；返回是否遇到背压） */
function broadcast(frame: PcmStreamFrame): boolean {
  // info 先推 IPC 窗口订阅者（无背压概念，发送失败即剔除该窗口）
  broadcastToSenders(frame);
  let blocked = false;
  for (const client of [...clients]) {
    try {
      const accepted = client.write(frame);
      if (accepted === false) {
        blocked = true;
      }
    } catch {
      clients.delete(client);
      try {
        client.close();
      } catch {
        // info 客户端已断开
      }
    }
  }
  return blocked;
}

/** 排空等待上限（毫秒）：连接异常时避免上游永久挂起 */
const DRAIN_TIMEOUT_MS = 5_000;

/** 给排空等待附加超时兜底 */
function withDrainTimeout(promise: Promise<void>): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, DRAIN_TIMEOUT_MS);
    (timer as { unref?: () => void }).unref?.();
    void promise.catch(() => undefined).finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** 等待所有订阅者排空接收缓冲（无背压立即返回） */
export async function awaitPcmStreamDrain(): Promise<void> {
  if (!backpressured) {
    return;
  }
  backpressured = false;
  const waiters: Promise<void>[] = [];
  for (const client of [...clients]) {
    if (client.drained) {
      waiters.push(withDrainTimeout(client.drained()));
    }
  }
  await Promise.all(waiters);
}

/** 开始一段连续 PCM 流（无订阅者时返回 false） */
export function startPcmStream(sampleRate: number): boolean {
  if (!hasPcmStreamClient()) {
    return false;
  }
  const frame: PcmStreamFrame = {
    type: 'start',
    sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24_000,
  };
  // info 分片合成会多次调用会话说起：不在这里清空队列，避免切断上一片
  backpressured = broadcast(frame);
  return true;
}

/** 推送一片 Float32 PCM（转 Int16 小端后 base64） */
export function pushPcmStreamChunk(samples: Float32Array): boolean {
  if (!hasPcmStreamClient() || samples.length === 0) {
    return false;
  }
  const buffer = Buffer.alloc(samples.length * 2);
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index]));
    const value = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    buffer.writeInt16LE(Math.round(value), index * 2);
  }
  // info 记录背压：调用方可据此暂停上游（如 ffmpeg 解码输出）
  backpressured = broadcast({ type: 'chunk', data: buffer.toString('base64') });
  return true;
}

/** 结束当前 PCM 流 */
export function endPcmStream(): void {
  if (!hasPcmStreamClient()) {
    return;
  }
  backpressured = broadcast({ type: 'end' });
}

/** 立即停止并清空渲染层播放队列 */
export function stopPcmStream(): void {
  if (!hasPcmStreamClient()) {
    return;
  }
  broadcast({ type: 'stop' });
}

/** 调整渲染层播放增益 */
export function setPcmStreamGain(gain: number): boolean {
  if (!hasPcmStreamClient()) {
    return false;
  }
  broadcast({ type: 'gain', gain: Math.max(0, Math.min(1, Number.isFinite(gain) ? gain : 1)) });
  return true;
}
