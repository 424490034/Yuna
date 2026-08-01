// info useWebBrowserSync Hook 单元测试
// info 覆盖标签页列表加载、创建、更新、删除、过滤、错误处理

import { renderHook, act, waitFor } from '@testing-library/react';
import { useWebBrowserSync } from '../useWebBrowserSync';
import { SyncApiClient, WebBrowserTabData } from '../apiClient';


// info 模拟 useRetry，直接执行 fn（使用稳定引用）
const mockExecuteWithRetry = async <T,>(fn: () => Promise<T>) => fn();
jest.mock('../useRetry', () => ({
  useRetry: () => ({
    executeWithRetry: mockExecuteWithRetry,
    cancel: jest.fn(),
  }),
}));

// info 创建模拟客户端
function createMockClient(overrides: Partial<SyncApiClient> = {}) {
  return {
    listWebBrowserTabs: jest.fn(),
    saveWebBrowserTab: jest.fn(),
    loadWebBrowserTab: jest.fn(),
    deleteWebBrowserTab: jest.fn(),
    ...overrides,
  } as unknown as SyncApiClient;
}

// info 辅助：创建标签页数据
function makeTab(overrides: Partial<WebBrowserTabData> = {}): WebBrowserTabData {
  return {
    id: 'tab-1',
    url: 'https://example.com',
    title: 'Example',
    position: 0,
    pinned: false,
    muted: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('useWebBrowserSync', () => {
  // info 初始加载标签页列表
  it('应该在挂载时加载标签页列表', async () => {
    const tab = makeTab();
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({
        tabs: [tab],
        total: 1,
      }),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.tabs).toEqual([tab]);
    });

    expect(client.listWebBrowserTabs).toHaveBeenCalled();
  });

  // info 创建标签页
  it('应该创建标签页', async () => {
    const newTab = makeTab({ id: 'new-tab', url: 'https://new.com' });
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({ tabs: [], total: 0 }),
      saveWebBrowserTab: jest.fn().mockResolvedValue({ tab: newTab }),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let savedTab: WebBrowserTabData | null = null;
    await act(async () => {
      savedTab = await result.current.saveTab({
        url: 'https://new.com',
        title: 'New Tab',
      });
    });

    expect(savedTab).toEqual(newTab);
    expect(client.saveWebBrowserTab).toHaveBeenCalledWith({
      url: 'https://new.com',
      title: 'New Tab',
    });
  });

  // info 更新标签页
  it('应该更新标签页', async () => {
    const existingTab = makeTab();
    const updatedTab = makeTab({ title: 'Updated' });
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({ tabs: [existingTab], total: 1 }),
      saveWebBrowserTab: jest.fn().mockResolvedValue({ tab: updatedTab }),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let savedTab: WebBrowserTabData | null = null;
    await act(async () => {
      savedTab = await result.current.saveTab({
        id: 'tab-1',
        url: 'https://example.com',
        title: 'Updated',
      });
    });

    expect(savedTab).toEqual(updatedTab);
    expect(client.saveWebBrowserTab).toHaveBeenCalledWith({
      id: 'tab-1',
      url: 'https://example.com',
      title: 'Updated',
    });
  });

  // info 删除标签页
  it('应该删除标签页', async () => {
    const tab = makeTab();
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({ tabs: [tab], total: 1 }),
      deleteWebBrowserTab: jest.fn().mockResolvedValue({ deleted: true, id: 'tab-1' }),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let deleted = false;
    await act(async () => {
      deleted = await result.current.deleteTab('tab-1');
    });

    expect(deleted).toBe(true);
    expect(client.deleteWebBrowserTab).toHaveBeenCalledWith('tab-1');
  });

  // info 保存失败返回 null
  it('应该在保存失败时返回 null', async () => {
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({ tabs: [], total: 0 }),
      saveWebBrowserTab: jest.fn().mockRejectedValue(new Error('保存失败')),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let savedTab: WebBrowserTabData | null = null;
    await act(async () => {
      savedTab = await result.current.saveTab({
        url: 'https://example.com',
        title: 'Example',
      });
    });

    expect(savedTab).toBeNull();
  });

  // info 删除失败返回 false
  it('应该在删除失败时返回 false', async () => {
    const tab = makeTab();
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({ tabs: [tab], total: 1 }),
      deleteWebBrowserTab: jest.fn().mockRejectedValue(new Error('删除失败')),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let deleted = false;
    await act(async () => {
      deleted = await result.current.deleteTab('tab-1');
    });

    expect(deleted).toBe(false);
  });

  // info 过滤固定标签页
  it('应该支持 pinnedOnly 过滤', async () => {
    const client = createMockClient({
      listWebBrowserTabs: jest.fn().mockResolvedValue({ tabs: [], total: 0 }),
    });

    const { result } = renderHook(() => useWebBrowserSync(client));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.pinnedOnly).toBe(false);

    await act(async () => {
      result.current.setPinnedOnly(true);
    });

    expect(result.current.pinnedOnly).toBe(true);
  });
});