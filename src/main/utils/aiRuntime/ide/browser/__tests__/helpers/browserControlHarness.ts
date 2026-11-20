// info 浏览器控制端到端测试替身：脚本化窗口按命令类型自动回执，支持挂起与延迟

import { EventEmitter } from 'node:events';

import { resolveBrowserCommandResult } from '../../browserControl';

/** 渲染层回执 */
export type RendererReply = { ok: true; result?: unknown } | { ok: false; error: string };

/** 事件发射器替身 */
export class FakeEmitter {
  private readonly emitter = new EventEmitter();

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.on(event, listener);
    return this;
  }

  once(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.once(event, listener);
    return this;
  }

  removeListener(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.removeListener(event, listener);
    return this;
  }

  emit(event: string, ...args: unknown[]): boolean {
    return this.emitter.emit(event, ...args);
  }
}

/** 脚本化浏览器窗口：按命令类型自动回执，可配置挂起与延迟 */
export interface ScriptedWindow {
  /** 窗口替身 */
  window: FakeEmitter;
  /** 渲染层 webContents 替身 */
  webContents: FakeEmitter;
  /** 已发送的命令类型序列 */
  sentTypes: string[];
  /** 设置某命令的自动回执（hang 表示永不回执） */
  setReply(type: string, reply: RendererReply | 'hang'): void;
  /** 设置自动回执延迟（毫秒） */
  setDelay(ms: number): void;
}

/** 构造脚本化浏览器窗口 */
export function makeScriptedWindow(id: number): ScriptedWindow {
  const sentTypes: string[] = [];
  const replies = new Map<string, RendererReply | 'hang'>();
  let delayMs = 0;
  const send = (_channel: string, payload: unknown): void => {
    const command = payload as { commandId?: string; type?: string };
    const type = String(command.type ?? '');
    const commandId = command.commandId;
    sentTypes.push(type);
    const reply = replies.get(type);
    if (!reply || reply === 'hang' || !commandId) {
      return;
    }
    setTimeout(() => {
      resolveBrowserCommandResult({ commandId, ...reply });
    }, delayMs);
  };
  const webContents = Object.assign(new FakeEmitter(), { id, send });
  const window = Object.assign(new FakeEmitter(), {
    webContents,
    isDestroyed: () => false,
  });
  return {
    window,
    webContents,
    sentTypes,
    setReply: (type, reply) => {
      replies.set(type, reply);
    },
    setDelay: (ms) => {
      delayMs = Math.max(0, ms);
    },
  };
}
