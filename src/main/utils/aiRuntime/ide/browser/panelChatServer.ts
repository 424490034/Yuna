// info Yuna 自有侧栏对话回环服务：仅绑定 127.0.0.1，供 native host 连接桥接扩展对话
// info 每连接一个对话桥（可注入工厂便于测试），token 鉴权，发现文件发布端口与令牌

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';

import { resolveRelaySharedDir } from './v2/runtime';
import type { PanelChatBridge } from './panelChatBridge';
import { parsePanelInboundFrame, type PanelOutboundFrame } from './panelChatBridgeCore';

/** 发现文件相对路径（与 relay 发现同目录） */
export const PANEL_CHAT_DISCOVERY_FILE = path.join('browser-relay', 'panel-chat-endpoint.json');

/** 发现文件协议版本 */
export const PANEL_CHAT_PROTOCOL_VERSION = 1;

/** 发现信息 */
export interface PanelChatDiscovery {
  /** 协议版本 */
  protocol: number;
  /** 端口 */
  port: number;
  /** 访问令牌 */
  token: string;
  /** 进程 id */
  pid: number;
}

/** 对话桥工厂：由连接提供出站 sink */
export type PanelChatBridgeFactory = (
  sink: (frame: PanelOutboundFrame) => void,
) => PanelChatBridge | Promise<PanelChatBridge>;

/** 服务启动入参 */
export interface PanelChatServerOptions {
  /** 共享目录，缺省按平台解析 */
  sharedDir?: string;
  /** 对话桥工厂，缺省接真实 IDE Agent */
  createBridge?: PanelChatBridgeFactory;
}

/** 服务句柄 */
export interface PanelChatServerHandle {
  /** 实际监听端口 */
  port: number;
  /** 访问令牌 */
  token: string;
  /** 停止并清理发现文件 */
  stop: () => Promise<void>;
}

/** 解析发现文件路径 */
export function resolvePanelChatDiscoveryPath(sharedDir: string): string {
  return path.join(sharedDir, PANEL_CHAT_DISCOVERY_FILE);
}

/**
 * 读取发现信息
 * @param sharedDir 共享目录
 * @returns 发现信息；缺失或损坏返回 null
 */
export async function readPanelChatDiscovery(sharedDir: string): Promise<PanelChatDiscovery | null> {
  try {
    const raw = await fs.readFile(resolvePanelChatDiscoveryPath(sharedDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.port !== 'number' ||
      typeof record.token !== 'string' ||
      record.token.length === 0
    ) {
      return null;
    }
    return {
      protocol:
        typeof record.protocol === 'number' ? record.protocol : PANEL_CHAT_PROTOCOL_VERSION,
      port: record.port,
      token: record.token,
      pid: typeof record.pid === 'number' ? record.pid : 0,
    };
  } catch {
    return null;
  }
}

/** 安全发送 JSON 帧 */
function safeSend(socket: WebSocket, message: unknown): void {
  try {
    // info readyState=1 且仅 OPEN 时发送
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(message));
    }
  } catch {
    // info 发送异常静默，避免影响其它连接
  }
}

/** 从原始帧解析对象 */
function readRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  return raw as Record<string, unknown>;
}

/** 建立单连接处理 */
function handleConnection(
  socket: WebSocket,
  token: string,
  createBridge: PanelChatBridgeFactory,
): void {
  let authed = false;
  let bridge: PanelChatBridge | null = null;

  /** 鉴权后惰性创建对话桥 */
  async function ensureBridge(): Promise<PanelChatBridge> {
    if (!bridge) {
      bridge = await createBridge((frame) => safeSend(socket, { t: 'frame', frame }));
    }
    return bridge;
  }

  socket.on('message', (data) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.toString());
    } catch {
      return;
    }
    const record = readRecord(parsed);
    if (!record) {
      return;
    }
    if (!authed) {
      if (record.t === 'hello' && record.token === token) {
        authed = true;
        void ensureBridge()
          .then(() => safeSend(socket, { t: 'helloOk' }))
          .catch(() => socket.close(4002, 'bridge-failed'));
      } else {
        socket.close(4001, 'auth-failed');
      }
      return;
    }
    if (record.t === 'frame') {
      const frame = parsePanelInboundFrame(record.frame);
      if (frame) {
        void ensureBridge()
          .then((created) => created.core.handleInboundFrame(frame))
          .catch(() => undefined);
      }
    }
  });

  socket.on('close', () => {
    bridge?.dispose();
    bridge = null;
  });
}

/**
 * 启动侧栏对话回环服务
 * @param options 共享目录与对话桥工厂
 * @returns 服务句柄（含端口与令牌）
 */
export async function startPanelChatServer(
  options: PanelChatServerOptions = {},
): Promise<PanelChatServerHandle> {
  const sharedDir = options.sharedDir ?? resolveRelaySharedDir();
  const createBridge: PanelChatBridgeFactory =
    options.createBridge ??
    (async (sink) => {
      const { createPanelChatBridge } = await import('./panelChatBridge');
      return createPanelChatBridge({ sink });
    });
  const token = randomUUID().replace(/-/g, '');
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });

  await new Promise<void>((resolve, reject) => {
    wss.once('listening', () => resolve());
    wss.once('error', reject);
  });

  wss.on('connection', (socket) => handleConnection(socket, token, createBridge));

  const address = wss.address() as AddressInfo | null;
  const port = address ? address.port : 0;
  const discovery: PanelChatDiscovery = {
    protocol: PANEL_CHAT_PROTOCOL_VERSION,
    port,
    token,
    pid: process.pid,
  };
  const discoveryPath = resolvePanelChatDiscoveryPath(sharedDir);
  await fs.mkdir(path.dirname(discoveryPath), { recursive: true }).catch(() => undefined);
  await fs.writeFile(discoveryPath, JSON.stringify(discovery), 'utf8');

  let stopped = false;
  return {
    port,
    token,
    async stop(): Promise<void> {
      if (stopped) {
        return;
      }
      stopped = true;
      await fs.rm(discoveryPath, { force: true }).catch(() => undefined);
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
