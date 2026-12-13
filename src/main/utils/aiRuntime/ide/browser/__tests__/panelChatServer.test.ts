/**
 * @jest-environment node
 */
// info 回环对话服务单测：token 鉴权、发现文件、open 帧往返

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

import {
  readPanelChatDiscovery,
  resolvePanelChatDiscoveryPath,
  startPanelChatServer,
  type PanelChatServerHandle,
} from '../panelChatServer';
import {
  createPanelChatBridgeCore,
  type PanelChatModel,
  type PanelChatPorts,
  type PanelOutboundSink,
} from '../panelChatBridgeCore';

/** 测试模型目录 */
const MODELS: PanelChatModel[] = [{ id: 'm1', provider: 'p', name: 'M1', key: 'p/m1' }];

/** 构造注入端口的对话桥工厂 */
function makeFactory() {
  return (sink: PanelOutboundSink) => {
    const ports: PanelChatPorts = {
      createThread: async () => ({ sessionKey: 't1' }),
      send: async () => undefined,
      abort: async () => undefined,
      listModels: async () => MODELS,
      listPastSessions: async () => [],
    };
    return {
      core: createPanelChatBridgeCore(ports, sink),
      dispose: () => undefined,
    };
  };
}

/** 等待一条消息并解析 */
function waitMessage(ws: WebSocket, timeoutMs = 3000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待消息超时')), timeoutMs);
    ws.once('message', (data: Buffer) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
  });
}

/** 等待连接打开 */
function waitOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
}

/** 连接并完成 hello 握手 */
async function connect(port: number, token: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await waitOpen(ws);
  ws.send(JSON.stringify({ t: 'hello', token }));
  const hello = await waitMessage(ws);
  expect(hello).toEqual({ t: 'helloOk' });
  return ws;
}

describe('panelChatServer', () => {
  let sharedDir = '';
  let handle: PanelChatServerHandle;

  beforeAll(async () => {
    sharedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-panel-chat-'));
    handle = await startPanelChatServer({ sharedDir, createBridge: makeFactory() });
  });

  afterAll(async () => {
    await handle.stop();
    await fs.rm(sharedDir, { recursive: true, force: true });
  });

  it('发布可读取的发现文件', async () => {
    const info = await readPanelChatDiscovery(sharedDir);
    expect(info).not.toBeNull();
    expect(info?.port).toBe(handle.port);
    expect(info?.token).toBe(handle.token);
    await expect(fs.stat(resolvePanelChatDiscoveryPath(sharedDir))).resolves.toBeTruthy();
  });

  it('握手后 open 帧返回 ready', async () => {
    const ws = await connect(handle.port, handle.token);
    ws.send(JSON.stringify({ t: 'frame', frame: { op: 'open', cwd: '/w', title: 'T' } }));
    const reply = await waitMessage(ws);
    expect(reply).toEqual({
      t: 'frame',
      frame: { op: 'ready', sessionKey: 't1', models: MODELS },
    });
    ws.close();
  });

  it('错误 token 被拒绝关闭', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${handle.port}`);
    await waitOpen(ws);
    const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
    ws.send(JSON.stringify({ t: 'hello', token: 'wrong' }));
    await expect(closed).resolves.toBe(4001);
  });
});
