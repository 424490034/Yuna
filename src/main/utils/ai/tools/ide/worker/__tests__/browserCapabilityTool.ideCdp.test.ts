// info 外置浏览器能力的 IDE 接管测试：占位参数归一、端点缺失报错与普通参数透传。

/** Relay 连接状态替身（固定未连接，走专用 profile 分支） */
const mockRelayState = { connected: false };

jest.mock('../browserRelayHost', () => ({
  ensureYunaBrowserRelay: jest.fn(async () => ({
    running: true,
    connected: mockRelayState.connected,
  })),
  isYunaBrowserRelayConnected: jest.fn(async () => mockRelayState.connected),
}));

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createBrowserCapabilityTool,
  type BrowserPreludeFactory,
} from '../browserCapabilityTool';
import type { CapabilityToolSession } from '../capabilityToolTypes';

/** 构造最小能力会话（单测用） */
function makeSession(): CapabilityToolSession {
  return {
    cwd: process.cwd(),
    hasUI: false,
    settings: {},
    getSessionFile: () => null,
    getSessionSpawns: () => null,
    getSessionId: () => 'session-test',
  };
}

/** 临时 userData 目录写入端口文件并注入环境变量；返回清理函数 */
function useDevToolsPort(portLine?: string): () => void {
  const dir = mkdtempSync(path.join(tmpdir(), 'yuna-ide-cdp-'));
  if (portLine !== undefined) {
    writeFileSync(path.join(dir, 'DevToolsActivePort'), `${portLine}\n`);
  }
  const previous = process.env.YUNA_USER_DATA_DIR;
  process.env.YUNA_USER_DATA_DIR = dir;
  return () => {
    if (previous === undefined) {
      delete process.env.YUNA_USER_DATA_DIR;
    } else {
      process.env.YUNA_USER_DATA_DIR = previous;
    }
    rmSync(dir, { recursive: true, force: true });
  };
}

/** 构造记录调用参数的浏览器能力替身 */
function makeRecordingFactory(calls: unknown[]): BrowserPreludeFactory {
  return () => ({
    name: 'browser',
    invoke: async (params) => {
      calls.push(params);
      return { content: [] };
    },
  });
}

describe('browserCapabilityTool IDE 接管', () => {
  beforeEach(() => {
    mockRelayState.connected = false;
  });

  it('端点可用时描述追加真实 CDP 入口', () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory([]));
      expect(tool.description).toContain('app.cdp_url="http://127.0.0.1:51234"');
    } finally {
      cleanup();
    }
  });

  it('app.cdp_url 为 ide 时归一为真实端点', async () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      await tool.invoke({ action: 'open', url: 'https://example.com', app: { cdp_url: 'ide' } });
      expect(calls[0]).toEqual({
        action: 'open',
        url: 'https://example.com',
        app: { cdp_url: 'http://127.0.0.1:51234', relay: false },
      });
    } finally {
      cleanup();
    }
  });

  it('app.ide 为 true 时归一为真实端点', async () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      await tool.invoke({ action: 'open', url: 'https://example.com', app: { ide: true } });
      expect(calls[0]).toEqual({
        action: 'open',
        url: 'https://example.com',
        app: { cdp_url: 'http://127.0.0.1:51234', relay: false },
      });
    } finally {
      cleanup();
    }
  });

  it('端点缺失时返回明确错误结果且不启动浏览器', async () => {
    const cleanup = useDevToolsPort();
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      const result = await tool.invoke({
        action: 'open',
        url: 'https://example.com',
        app: { cdp_url: 'ide' },
      });
      expect(result.isError).toBe(true);
      expect(calls).toHaveLength(0);
      expect(result.content[0]).toEqual({
        type: 'text',
        text: expect.stringContaining('CDP'),
      });
    } finally {
      cleanup();
    }
  });

  it('未请求 IDE 时保持传入的 cdp_url 不变', async () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      await tool.invoke({
        action: 'open',
        url: 'https://example.com',
        app: { cdp_url: 'http://127.0.0.1:9222' },
      });
      expect(calls[0]).toEqual({
        action: 'open',
        url: 'https://example.com',
        app: { cdp_url: 'http://127.0.0.1:9222', relay: false },
      });
    } finally {
      cleanup();
    }
  });
});
