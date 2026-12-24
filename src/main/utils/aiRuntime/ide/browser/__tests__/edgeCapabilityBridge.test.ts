/**
 * @jest-environment node
 */
// info Edge 窗口统一浏览器能力直达路由测试：target 标签页匹配与映射失败不外发

/** 模拟 Edge 窗口标签页状态 */
let mockTabs: Array<{ tabId: string; url: string; title: string }> = [];

/** 模拟 Edge 原生动作执行结果 */
const mockRunEdgeBrowserTool = jest.fn(async (..._args: unknown[]): Promise<string> => 'ok');

jest.mock('../edgeBrowserControl', () => ({
  readEdgeBrowserState: () => ({ tabs: mockTabs }),
}));
jest.mock('../edgeBrowserToolBridge', () => ({
  runEdgeBrowserTool: (...args: unknown[]) => mockRunEdgeBrowserTool(...args),
}));

import { runEdgeCapabilityTool } from '../edgeCapabilityBridge';
import type { EdgeBrowserSurface } from '../edgeBrowserSurface';

/** 构造最小 Edge 表面桩 */
function makeSurface(): EdgeBrowserSurface {
  return { window: { id: 1 } as unknown as EdgeBrowserSurface['window'], tabId: 'tab-1' };
}

beforeEach(() => {
  mockTabs = [
    { tabId: 'tab-1', url: 'http://127.0.0.1:9400/', title: 'AgentChat Tool Test Page' },
    { tabId: 'tab-2', url: 'https://example.com/docs', title: 'Example Docs' },
  ];
  mockRunEdgeBrowserTool.mockClear();
});

describe('runEdgeCapabilityTool', () => {
  it('无 target 时直接执行映射动作', async () => {
    const out = await runEdgeCapabilityTool(makeSurface(), { action: 'snapshot' }, 'D:/ws');
    expect(out).toBe('ok');
    expect(mockRunEdgeBrowserTool).toHaveBeenCalledWith(
      expect.objectContaining({ tabId: 'tab-1' }),
      expect.objectContaining({ action: 'readPage' }),
      'D:/ws',
    );
  });

  it('target 按标题命中标签页并注入 tabId', async () => {
    await runEdgeCapabilityTool(
      makeSurface(),
      { action: 'act', operation: 'click', selector: '#go', target: 'AgentChat' },
      'D:/ws',
    );
    const passed = mockRunEdgeBrowserTool.mock.calls[0] as unknown[];
    expect(passed[1]).toEqual({ action: 'clickElement', selector: '#go', tabId: 'tab-1' });
  });

  it('target 按 URL 片段命中标签页并注入 tabId', async () => {
    await runEdgeCapabilityTool(
      makeSurface(),
      { action: 'snapshot', target: 'example.com' },
      'D:/ws',
    );
    const passed = mockRunEdgeBrowserTool.mock.calls[0] as unknown[];
    expect(passed[1]).toEqual({ action: 'readPage', tabId: 'tab-2' });
  });

  it('target 找不到标签页时返回可读错误且不外发', async () => {
    const out = await runEdgeCapabilityTool(
      makeSurface(),
      { action: 'snapshot', target: '不存在' },
      'D:/ws',
    );
    expect(out).toContain('找不到');
    expect(mockRunEdgeBrowserTool).not.toHaveBeenCalled();
  });

  it('映射失败时返回错误且不外发', async () => {
    const out = await runEdgeCapabilityTool(
      makeSurface(),
      { action: 'act', operation: 'click' },
      'D:/ws',
    );
    expect(out).toContain('error:');
    expect(mockRunEdgeBrowserTool).not.toHaveBeenCalled();
  });
});
