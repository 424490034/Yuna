// info 能力资源释放兜底测试：能力工厂失败时释放路径不得抛出未处理拒绝
// info 释放路径由 worker 运行时统一兜底（诊断日志），本文件覆盖处理器自身的释放语义

// info relay 探活替身：固定已连接，让外置能力正常进入工厂调用
const mockRelayState = { connected: true, endpointUrl: 'http://127.0.0.1:42521' };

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

describe('外置浏览器能力释放路径', () => {
  it('能力工厂失败后释放视为无资源可释放（不抛错）', async () => {
    const factory: BrowserPreludeFactory = async () => {
      throw new Error('浏览器能力初始化失败');
    };
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    // info 外置适配器把工厂失败捕获为业务错误，不让释放路径再次抛出
    const result = await tool.invoke({ action: 'tabs' });
    expect(result.outcome).toBe('business-error');
    // info 工厂失败即视为无资源可释放：缓存的 rejected promise 不得让释放路径再次抛出
    await expect(tool.close?.()).resolves.toBeUndefined();
  });

  it('能力工厂失败后重复释放依然不抛错', async () => {
    const factory: BrowserPreludeFactory = async () => {
      throw new Error('浏览器能力初始化失败');
    };
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    const result = await tool.invoke({ action: 'tabs' });
    expect(result.outcome).toBe('business-error');
    await expect(tool.close?.()).resolves.toBeUndefined();
    await expect(tool.close?.()).resolves.toBeUndefined();
  });
});
