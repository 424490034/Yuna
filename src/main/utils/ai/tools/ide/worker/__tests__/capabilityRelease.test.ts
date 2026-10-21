// info 能力资源释放兜底测试：能力工厂失败时释放路径不得抛出未处理拒绝
// info 释放路径由 worker 运行时统一兜底（诊断日志），本文件覆盖处理器自身的释放语义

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
    await expect(tool.invoke({ action: 'tabs' })).rejects.toThrow(/初始化失败/);
    // info 工厂失败即视为无资源可释放：缓存的 rejected promise 不得让释放路径再次抛出
    await expect(tool.close?.()).resolves.toBeUndefined();
  });

  it('能力工厂失败后重复释放依然不抛错', async () => {
    const factory: BrowserPreludeFactory = async () => {
      throw new Error('浏览器能力初始化失败');
    };
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await expect(tool.invoke({ action: 'tabs' })).rejects.toThrow(/初始化失败/);
    await expect(tool.close?.()).resolves.toBeUndefined();
    await expect(tool.close?.()).resolves.toBeUndefined();
  });
});
