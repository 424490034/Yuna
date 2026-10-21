// info 快捷固定与深链工具测试（localStorage 持久化 + URL 参数解析 + 固定切换）

import {
  PINNED_TOOLS_STORAGE_KEY,
  isBuiltinToolId,
  readPinnedTools,
  readToolIdFromUrl,
  togglePinnedTool,
  writePinnedTools,
} from '../pinnedTools';

// info 重建 window.location（只覆盖用例关心的字段）
function setLocation(search: string, hash: string): void {
  Object.defineProperty(window, 'location', {
    value: { search, hash },
    writable: true,
    configurable: true,
  });
}

describe('pinnedTools 持久化', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('无存储时返回空数组', () => {
    expect(readPinnedTools()).toEqual([]);
  });

  it('写入后读取并去重', () => {
    writePinnedTools(['claude-code', 'kimi-code', 'claude-code']);
    expect(readPinnedTools()).toEqual(['claude-code', 'kimi-code']);
    expect(window.localStorage.getItem(PINNED_TOOLS_STORAGE_KEY)).toBe(
      JSON.stringify(['claude-code', 'kimi-code']),
    );
  });

  it('非法 JSON 与非法条目被忽略', () => {
    window.localStorage.setItem(PINNED_TOOLS_STORAGE_KEY, '{broken');
    expect(readPinnedTools()).toEqual([]);
    window.localStorage.setItem(PINNED_TOOLS_STORAGE_KEY, JSON.stringify(['pi', 1, null, '']));
    expect(readPinnedTools()).toEqual(['pi']);
  });

  it('切换固定状态新增与移除', () => {
    expect(togglePinnedTool([], 'pi')).toEqual(['pi']);
    expect(togglePinnedTool(['pi'], 'pi')).toEqual([]);
    expect(togglePinnedTool(['pi'], 'hermes')).toEqual(['pi', 'hermes']);
  });
});

describe('readToolIdFromUrl', () => {
  it('优先读取 search 段', () => {
    setLocation('?tool=minimax-code', '');
    expect(readToolIdFromUrl()).toBe('minimax-code');
  });

  it('search 段缺失时读取 hash 段查询串', () => {
    setLocation('', '#/code-cli?tool=kimi-code');
    expect(readToolIdFromUrl()).toBe('kimi-code');
  });

  it('无深链参数返回空串', () => {
    setLocation('', '');
    expect(readToolIdFromUrl()).toBe('');
  });
});

describe('isBuiltinToolId', () => {
  it('内置工具命中，未知工具不命中', () => {
    expect(isBuiltinToolId('claude-code')).toBe(true);
    expect(isBuiltinToolId('unknown-cli')).toBe(false);
  });
});
