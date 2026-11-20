/**
 * @jest-environment node
 */
// info Edge 标签页复用测试：无活动标记时复用唯一存活视图、
// info 多视图不擅自挑选、显式 tabId 未命中时诚实失败

const mockExecuteJs = jest.fn(async (): Promise<unknown> => ({
  ok: true,
  selector: '#a',
}));
const mockResolveTab = jest.fn(
  (_win: unknown, _tabId?: string): string | undefined => undefined,
);
let mockTabIds: string[] = ['tab-1'];

jest.mock('../../../agents/edge/edgeIpc/edgeWebViewHost', () => ({
  captureEdgeViewScreenshot: async () => undefined,
  executeEdgeViewJavaScript: () => mockExecuteJs(),
  getActiveEdgeViewTabId: () => undefined,
  getEdgeViewSnapshot: () => ({ tabId: 'tab-1', url: '', title: '', loading: false }),
  getEdgeViewWebContents: () => undefined,
  listEdgeViewTabIds: () => mockTabIds,
  navigateEdgeView: async () => undefined,
  resolveEdgeViewTabId: (win: unknown, tabId?: string) =>
    mockResolveTab(win, tabId),
  waitEdgeViewLoadSettled: async () => true,
}));

import type { BrowserWindow } from 'electron';
import {
  executeEdgeBrowserAction,
  resolveActionTabId,
} from '../edgeBrowserControl';

/** 受控窗口（仅作为命名标识传入） */
const mockWin = {
  isDestroyed: (): boolean => false,
} as unknown as BrowserWindow;

beforeEach(() => {
  mockResolveTab.mockReset();
  mockResolveTab.mockReturnValue(undefined);
  mockExecuteJs.mockClear();
  mockTabIds = ['tab-1'];
});

describe('resolveActionTabId 复用', () => {
  it('无活动标记时复用唯一存活视图', () => {
    expect(resolveActionTabId(mockWin)).toBe('tab-1');
  });

  it('多个存活视图且无活动标记时不擅自挑选', () => {
    mockTabIds = ['tab-1', 'tab-2'];
    expect(resolveActionTabId(mockWin)).toBeUndefined();
  });

  it('显式 tabId 未命中时诚实失败，不改投其他标签页', () => {
    expect(resolveActionTabId(mockWin, 'tab-missing')).toBeUndefined();
  });

  it('显式 tabId 命中时按显式值使用', () => {
    mockResolveTab.mockReturnValue('tab-2');
    expect(resolveActionTabId(mockWin, 'tab-2')).toBe('tab-2');
  });

  it('动作执行复用唯一存活视图而不是报无可操作标签页', async () => {
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'hover',
      selector: '#a',
    });
    expect(result.ok).toBe(true);
    expect(mockExecuteJs).toHaveBeenCalledTimes(1);
  });
});
