// info 外置浏览器能力的 IDE 接管测试：占位参数归一、端点缺失报错与普通参数透传。

/** Relay 探活替身（固定未连接，走专用 profile 分支） */
const mockRelayState = { connected: false, endpointUrl: 'http://127.0.0.1:42521' };

jest.mock('../browserRelayHost', () => ({
  ensureYunaBrowserRelay: jest.fn(async () => ({
    running: true,
    connected: mockRelayState.connected,
  })),
  probeYunaBrowserRelay: jest.fn(async () => ({
    reachable: true,
    running: true,
    connected: mockRelayState.connected,
    endpointUrl: mockRelayState.endpointUrl,
  })),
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

  it('端点可用时描述追加真实 CDP 入口（字符串 app）', () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory([]));
      expect(tool.description).toContain('app="http://127.0.0.1:51234"');
    } finally {
      cleanup();
    }
  });

  it('端点缺失时描述不追加接管提示', () => {
    const cleanup = useDevToolsPort();
    try {
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory([]));
      expect(tool.description).not.toContain('接管 IDE 渲染进程');
    } finally {
      cleanup();
    }
  });

  it('显式 CDP 端点字符串原样透传，不注入对象或 relay 标记', async () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      await tool.invoke({
        action: 'open',
        url: 'https://example.com',
        app: 'http://127.0.0.1:9222',
      });
      expect(calls[0]).toEqual({
        action: 'open',
        url: 'https://example.com',
        app: 'http://127.0.0.1:9222',
      });
    } finally {
      cleanup();
    }
  });

  it('描述给出的 IDE 端点被直接传入时原样下发', async () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      await tool.invoke({
        action: 'open',
        url: 'https://example.com',
        app: 'http://127.0.0.1:51234',
      });
      expect(calls[0]).toEqual({
        action: 'open',
        url: 'https://example.com',
        app: 'http://127.0.0.1:51234',
      });
    } finally {
      cleanup();
    }
  });

  it('未指定 app 且 relay 不可用时注入 auto 字符串', async () => {
    const cleanup = useDevToolsPort('51234');
    try {
      const calls: unknown[] = [];
      const tool = createBrowserCapabilityTool(makeSession(), makeRecordingFactory(calls));
      await tool.invoke({ action: 'open', url: 'https://example.com' });
      expect(calls[0]).toEqual({
        action: 'open',
        url: 'https://example.com',
        app: 'auto',
      });
    } finally {
      cleanup();
    }
  });
});
