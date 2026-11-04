/**
 * @jest-environment node
 */
// info Edge 表面解析测试：以窗口 kind 判定会话来源，非 Edge 窗口不得劫持内置浏览器链路

/** 受控窗口实例（仅需 isDestroyed） */
const mockEdgeWindow = { isDestroyed: (): boolean => false, tag: 'edge' };
const mockOtherWindow = { isDestroyed: (): boolean => false, tag: 'other' };
const mockDeadWindow = { isDestroyed: (): boolean => true, tag: 'dead' };

/** 受控窗口注册表：yunaWinId → 窗口 */
const mockWindowById = new Map<string, unknown>([
  ['win-edge', mockEdgeWindow],
  ['win-other', mockOtherWindow],
  ['win-dead', mockDeadWindow],
]);

/** 受控窗口种类注册表：yunaWinId → kind（模拟窗口关闭后条目被移除） */
const createKindMap = (): Map<string, string> =>
  new Map<string, string>([
    ['win-edge', 'edgeBrowser'],
    ['win-other', 'layout'],
    ['win-dead', 'edgeBrowser'],
  ]);
let mockKindById = createKindMap();

/** 各窗口挂载的 Edge 视图 tabId */
let mockTabIdsByWindow = new Map<unknown, string[]>();

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: (id: string): unknown => mockWindowById.get(id) ?? null,
  getYunaWindowKindById: (id: string): string | null =>
    mockKindById.get(id) ?? null,
}));

const mockGetActiveEdgeViewTabId = jest.fn(
  (win?: unknown): string | undefined =>
    (mockTabIdsByWindow.get(win) ?? [])[0],
);
const mockResolveEdgeViewTabId = jest.fn(
  (win?: unknown, tabId?: string): string | undefined =>
    tabId ?? mockGetActiveEdgeViewTabId(win),
);
jest.mock('../../../agents/edge/edgeIpc/edgeWebViewHost', () => ({
  getActiveEdgeViewTabId: (win?: unknown) => mockGetActiveEdgeViewTabId(win),
  resolveEdgeViewTabId: (win?: unknown, tabId?: string) =>
    mockResolveEdgeViewTabId(win, tabId),
}));

import {
  isEdgeBrowserSessionWindow,
  resolveEdgeBrowserSurface,
} from '../edgeBrowserSurface';

beforeEach(() => {
  mockTabIdsByWindow = new Map<unknown, string[]>();
  mockKindById = createKindMap();
  jest.clearAllMocks();
});

describe('isEdgeBrowserSessionWindow', () => {
  it('缺失 yunaWinId 时返回 false', () => {
    expect(isEdgeBrowserSessionWindow(undefined)).toBe(false);
    expect(isEdgeBrowserSessionWindow('')).toBe(false);
  });

  it('Edge 窗口种类返回 true', () => {
    expect(isEdgeBrowserSessionWindow('win-edge')).toBe(true);
  });

  it('非 Edge 窗口种类返回 false（不按挂载视图兜底）', () => {
    mockTabIdsByWindow.set(mockOtherWindow, ['tab-9']);
    expect(isEdgeBrowserSessionWindow('win-other')).toBe(false);
  });

  it('窗口关闭后种类条目消失，返回 false', () => {
    mockKindById.delete('win-edge');
    expect(isEdgeBrowserSessionWindow('win-edge')).toBe(false);
    mockKindById.set('win-edge', 'edgeBrowser');
  });
});

describe('resolveEdgeBrowserSurface', () => {
  it('缺失 yunaWinId 时返回 null', () => {
    expect(resolveEdgeBrowserSurface(undefined)).toBeNull();
    expect(resolveEdgeBrowserSurface('')).toBeNull();
  });

  it('未知窗口返回 null', () => {
    expect(resolveEdgeBrowserSurface('win-unknown')).toBeNull();
  });

  it('窗口已销毁返回 null', () => {
    expect(resolveEdgeBrowserSurface('win-dead')).toBeNull();
  });

  it('Edge 独立窗口有标签页时返回窗口与 tabId', () => {
    mockTabIdsByWindow.set(mockEdgeWindow, ['tab-1']);
    expect(resolveEdgeBrowserSurface('win-edge')).toEqual({
      window: mockEdgeWindow,
      tabId: 'tab-1',
    });
  });

  it('Edge 独立窗口无标签页时只返回窗口', () => {
    expect(resolveEdgeBrowserSurface('win-edge')).toEqual({
      window: mockEdgeWindow,
    });
  });

  it('非 Edge 窗口即使挂载了 Edge 视图也不命中（防主窗口劫持）', () => {
    mockTabIdsByWindow.set(mockOtherWindow, ['tab-9']);
    expect(resolveEdgeBrowserSurface('win-other')).toBeNull();
  });

  it('Edge 窗口关闭后不再命中', () => {
    mockTabIdsByWindow.set(mockEdgeWindow, ['tab-1']);
    mockKindById.delete('win-edge');
    expect(resolveEdgeBrowserSurface('win-edge')).toBeNull();
    mockKindById.set('win-edge', 'edgeBrowser');
  });
});
