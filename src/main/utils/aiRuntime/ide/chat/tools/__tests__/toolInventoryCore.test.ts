/**
 * toolInventoryCore 测试 —— 工具清单与 find 可见性首轮冻结、跨轮稳定。
 */
import {
  GREP_FIND_HINT,
  findHintVisible,
  freezeToolDescription,
  renderToolInventory,
  resetToolInventoryCache,
} from '../toolInventoryCore';

beforeEach(() => {
  resetToolInventoryCache();
});

describe('toolInventoryCore', () => {
  it('工具清单首次渲染后跨调用保持同一文本与排序', () => {
    const entries = [
      { name: 'grep', description: 'search content\nwith newline' },
      { name: 'read', description: 'read file' },
    ];
    const first = renderToolInventory('scope', entries);
    const second = renderToolInventory('scope', [
      { name: 'read', description: 'changed description' },
      { name: 'grep', description: 'changed grep' },
    ]);
    expect(second).toBe(first);
    expect(first).toContain('- grep: search content with newline');
    expect(first.indexOf('- grep:')).toBeLessThan(first.indexOf('- read:'));
  });

  it('单工具描述冻结在首次文本', () => {
    expect(freezeToolDescription('scope', 'read', 'first')).toBe('first');
    expect(freezeToolDescription('scope', 'read', 'second')).toBe('first');
  });

  it('findHintVisible 首次调用即冻结，grep 提示只在 find 可见时出现', () => {
    expect(findHintVisible('scope', ['read', 'find', 'grep'])).toBe(true);
    expect(findHintVisible('scope', ['read', 'grep'])).toBe(true);
    expect(findHintVisible('other', ['read', 'grep'])).toBe(false);
    expect(GREP_FIND_HINT).toContain('use `find` first');
  });
});
