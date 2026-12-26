/**
 * 宿主共享远端流：为官方单订阅端点复用一条上游 async generator，并向各窗口扇出。
 * `frameForwarding/events` 会以后订阅替换前订阅；这里保持唯一上游订阅，
 * 为每个窗口维护独立 streamId 与帧序号，最后一名订阅者退出时再中止上游。
 */
import type { WebContents } from 'electron';
import { IpcMainKey } from '../../../../../consts';
import type { ResolvedDshRemoteMethod } from './cordisTypertFastPath';

/** 需要宿主侧共享上游订阅的远端流端点 */
const SHARED_REMOTE_STREAM_ENDPOINTS = new Set(['frameForwarding/events']);

/** 单个窗口的远端流订阅 */
interface SharedRemoteSubscriber {
  /** 发起窗口 */
  readonly sender: WebContents;
  /** 窗口内唯一流 id */
  readonly streamId: string;
  /** 本订阅下一帧序号 */
  seq: number;
}

/** 单端点共享上游及订阅者集合 */
interface SharedRemoteStreamState {
  /** 最近一次解析出的 Host 方法 */
  resolvedMethod?: ResolvedDshRemoteMethod;
  /** 最近一次解析出的调用参数 */
  hydratedArgs: unknown[];
  /** 窗口订阅（sender id + streamId → 订阅） */
  readonly subscribers: Map<string, SharedRemoteSubscriber>;
  /** 当前上游流的中止器 */
  controller?: AbortController;
  /** 上游是否正在运行 */
  running: boolean;
  /** 最近一次完整通道快照（rx → 通道状态） */
  channels: Map<string, unknown>;
  /** 是否已收到首个上游快照 */
  snapshotReady: boolean;
}
/** 共享远端流登记表（端点 → 状态） */
const sharedStreams = new Map<string, SharedRemoteStreamState>();

/** 判断端点是否必须共享唯一上游订阅 */
export function isSharedRemoteStreamEndpoint(namespace: string, method: string): boolean {
  return SHARED_REMOTE_STREAM_ENDPOINTS.has(`${namespace}/${method}`);
}
/** 构造窗口订阅键 */
function subscriberKey(senderId: number, streamId: string): string {
  return `${senderId}\u0000${streamId}`;
}
/** 向单个窗口发送流帧（窗口销毁后丢弃） */
function sendSubscriberFrame(subscriber: SharedRemoteSubscriber, payload: Record<string, unknown>): void {
  if (!subscriber.sender.isDestroyed()) {
    subscriber.sender.send(IpcMainKey.DshRemoteStreamFrame, {
      streamId: subscriber.streamId,
      seq: subscriber.seq,
      ...payload,
    });
  }
  subscriber.seq += 1;
}
/** 标准化上游错误为线上形态 */
function wireError(error: unknown): { code: string; message: string } {
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; message?: unknown };
    return {
      code: typeof record.code === 'string' && record.code ? record.code : 'gateway/remote-threw',
      message:
        typeof record.message === 'string' && record.message
          ? record.message
          : String(error),
    };
  }
  return { code: 'gateway/remote-threw', message: String(error) };
}
/** 向全部订阅窗口广播上游值 */
function broadcastValue(state: SharedRemoteStreamState, value: unknown): void {
  for (const subscriber of state.subscribers.values()) {
    sendSubscriberFrame(subscriber, { value });
  }
}
/** 向全部订阅窗口广播终局帧 */
function broadcastDone(state: SharedRemoteStreamState, error?: { code: string; message: string }): void {
  for (const subscriber of state.subscribers.values()) {
    sendSubscriberFrame(subscriber, error ? { done: true, error } : { done: true });
  }
}
/** 更新通道快照；仅消费 frame-forwarding 事件形状，其余事件原样透传 */
function updateChannelSnapshot(
  state: SharedRemoteStreamState,
  value: unknown,
): void {
  if (!value || typeof value !== 'object') {
    return;
  }
  const event = value as Record<string, unknown>;
  if (event.kind === 'snapshot' && Array.isArray(event.channels)) {
    state.channels = new Map();
    for (const item of event.channels) {
      if (item && typeof item === 'object') {
        const rx = (item as Record<string, unknown>).rx;
        if (typeof rx === 'string' && rx) {
          state.channels.set(rx, item);
        }
      }
    }
    state.snapshotReady = true;
    return;
  }
  if (event.kind === 'state' && typeof event.rx === 'string' && event.rx) {
    const channel = event.channel;
    const closed =
      channel &&
      typeof channel === 'object' &&
      (channel as Record<string, unknown>).state === 'closed';
    if (closed) {
      state.channels.delete(event.rx);
    } else if (channel !== undefined) {
      state.channels.set(event.rx, channel);
    }
    state.snapshotReady = true;
  }
}
/** 取本端点当前快照事件，供后加入窗口首帧回放 */
function snapshotEvent(state: SharedRemoteStreamState): Record<string, unknown> {
  return { kind: 'snapshot', channels: [...state.channels.values()] };
}
/** 移除订阅；最后一名订阅者退出时中止上游 */
function removeSubscriber(
  state: SharedRemoteStreamState,
  key: string,
): boolean {
  const removed = state.subscribers.delete(key);
  if (removed && state.subscribers.size === 0) {
    state.controller?.abort();
    for (const [endpoint, candidate] of sharedStreams) {
      if (candidate === state) { sharedStreams.delete(endpoint); break; }
    }
  }
  return removed;
}
/** 启动唯一上游订阅并把事件扇出到当前及后续窗口 */
function startUpstream(endpoint: string, state: SharedRemoteStreamState): void {
  if (state.running || !state.resolvedMethod) {
    return;
  }
  state.running = true;
  const controller = new AbortController();
  state.controller = controller;
  const method = state.resolvedMethod;
  const args = state.hydratedArgs;
  void (async () => {
    try {
      const passSignal =
        method.cancellation === true || method.cancellation === undefined;
      const stream = passSignal
        ? method.fn(...args, controller.signal)
        : method.fn(...args);
      for await (const value of stream as AsyncIterable<unknown>) {
        if (controller.signal.aborted) {
          return;
        }
        updateChannelSnapshot(state, value);
        broadcastValue(state, value);
      }
      if (!controller.signal.aborted) {
        broadcastDone(state);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        broadcastDone(state, wireError(error));
      }
    } finally {
      if (state.controller === controller) {
        state.controller = undefined;
        state.running = false;
        state.subscribers.clear();
        state.channels.clear();
        state.snapshotReady = false;
        state.resolvedMethod = undefined;
        state.hydratedArgs = [];
        if (sharedStreams.get(endpoint) === state) {
          sharedStreams.delete(endpoint);
        }
      }
    }
  })();
}
/** 订阅参数 */
export interface AttachSharedRemoteStreamInput {
  /** 发起窗口 */
  sender: WebContents;
  /** 窗口内唯一流 id */
  streamId: string;
  /** 端点命名空间 */
  namespace: string;
  /** 端点方法 */
  method: string;
  /** 已解析的 Host 方法 */
  resolvedMethod: ResolvedDshRemoteMethod;
  /** 已补齐的调用参数（不含 signal） */
  hydratedArgs: unknown[];
}
/** 接入共享远端流；首个订阅启动上游，后加入窗口回放当前快照 */
export function attachSharedRemoteStream(input: AttachSharedRemoteStreamInput): void {
  if (input.sender.isDestroyed()) {
    return;
  }
  const endpoint = `${input.namespace}/${input.method}`;
  let state = sharedStreams.get(endpoint);
  if (!state) {
    state = {
      hydratedArgs: [],
      subscribers: new Map(),
      running: false,
      channels: new Map(),
      snapshotReady: false,
    };
    sharedStreams.set(endpoint, state);
  }
  if (!state.running) {
    state.resolvedMethod = input.resolvedMethod;
    state.hydratedArgs = input.hydratedArgs;
  }
  const key = subscriberKey(input.sender.id, input.streamId);
  state.subscribers.delete(key);
  const subscriber: SharedRemoteSubscriber = {
    sender: input.sender,
    streamId: input.streamId,
    seq: 0,
  };
  state.subscribers.set(key, subscriber);
  input.sender.once('destroyed', () => {
    removeSubscriber(state, key);
  });
  if (state.snapshotReady) {
    sendSubscriberFrame(subscriber, { value: snapshotEvent(state) });
  }
  startUpstream(endpoint, state);
}
/** 取消指定窗口的共享流订阅 */
export function detachSharedRemoteStream(senderId: number, streamId: string): boolean {
  for (const state of sharedStreams.values()) {
    if (removeSubscriber(state, subscriberKey(senderId, streamId))) {
      return true;
    }
  }
  return false;
}
