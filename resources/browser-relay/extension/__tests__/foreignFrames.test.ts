/**
 * @jest-environment node
 */
// info 外部扩展帧清空：调试器被其它扩展帧拒绝时清空并隐藏该帧后重试

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 清空结果 */
interface SweepResult {
  found: number;
  emptied: string[];
}

/** 外部帧模块接口 */
interface ForeignFrames {
  FOREIGN_FRAME_REFUSAL: RegExp;
  pastForeignFrames<T>(tabId: number, request: () => Promise<T>): Promise<T>;
  onForeignFramesHidden(report: (tabId: number, frames: Array<{ extensionId: string; path: string }>) => void): void;
}

/** 在隔离上下文加载 foreign-frames.js */
function loadForeignFrames(executeScript: jest.Mock): ForeignFrames {
  const file = path.join(__dirname, '..', 'foreign-frames.js');
  const code = readFileSync(file, 'utf8');
  const context: Record<string, unknown> = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    Map,
    Set,
    Math,
    Number,
    String,
    Array,
    Object,
    Reflect,
    Promise,
    RegExp,
    chrome: {
      runtime: { id: 'a'.repeat(32) },
      dom: { openOrClosedShadowRoot: () => null },
      scripting: { executeScript },
    },
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { foreignFrames: ForeignFrames };
  return relay.foreignFrames;
}

/** 构造清空结果 */
function sweepResults(result: SweepResult, emptied: string[] = []): Array<Record<string, unknown>> {
  return [{ frameId: 0, result: { found: result.found, emptied } }];
}

describe('browser-relay 外部扩展帧清空', () => {
  it('请求成功时直接返回结果，不执行清空', async () => {
    const executeScript = jest.fn();
    const module = loadForeignFrames(executeScript);
    const result = await module.pastForeignFrames(1, async () => 'ok');
    expect(result).toBe('ok');
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('遇到其它扩展帧拒绝时清空后重试成功', async () => {
    const executeScript = jest.fn(async () => sweepResults({ found: 1, emptied: [] }));
    const module = loadForeignFrames(executeScript);
    const request = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(
        new Error('Cannot access a chrome-extension:// URL of different extension'),
      )
      .mockResolvedValueOnce('ok');
    const result = await module.pastForeignFrames(1, request);
    expect(result).toBe('ok');
    expect(executeScript).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('清空后没有发现外部扩展帧则原样抛出拒绝', async () => {
    const executeScript = jest.fn(async () => sweepResults({ found: 0 }));
    const module = loadForeignFrames(executeScript);
    const request = jest.fn(async () => {
      throw new Error('Cannot access a chrome-extension:// URL of different extension');
    });
    await expect(module.pastForeignFrames(1, request)).rejects.toThrow('different extension');
    expect(executeScript).toHaveBeenCalledTimes(1);
  });

  it('非拒绝类错误不触发清空', async () => {
    const executeScript = jest.fn();
    const module = loadForeignFrames(executeScript);
    const request = jest.fn(async () => {
      throw new Error('目标已分离');
    });
    await expect(module.pastForeignFrames(1, request)).rejects.toThrow('目标已分离');
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('上报被清空的外部扩展帧', async () => {
    const foreignId = 'b'.repeat(32);
    const executeScript = jest.fn(async () =>
      sweepResults({ found: 1 }, [`chrome-extension://${foreignId}/menu.html`]),
    );
    const module = loadForeignFrames(executeScript);
    const reports: Array<{ tabId: number; frames: Array<{ extensionId: string; path: string }> }> = [];
    module.onForeignFramesHidden((tabId, frames) => {
      reports.push({ tabId, frames });
    });
    const request = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(
        new Error('Cannot access a chrome-extension:// URL of different extension'),
      )
      .mockResolvedValueOnce('ok');
    await module.pastForeignFrames(3, request);
    expect(reports).toHaveLength(1);
    expect(reports[0].tabId).toBe(3);
    expect(reports[0].frames[0]).toEqual({ extensionId: foreignId, path: 'menu.html' });
  });
});
