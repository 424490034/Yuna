/**
 * @jest-environment node
 */
// info ToolRegistry 单元测试
// info 测试 register/deregister/getAll/selectActive/getByNamespace/has/size

import { ToolRegistry } from '../ToolRegistry';
import type { ToolEntry, ToolApplyScope } from '../types';

// info 辅助：创建测试用 ToolEntry
function createEntry(overrides: Partial<ToolEntry> = {}): ToolEntry {
  return {
    name: overrides.name ?? 'test_tool',
    namespace: overrides.namespace ?? 'builtin',
    description: overrides.description ?? 'Test tool description',
    defer: overrides.defer ?? 'auto',
    applies: overrides.applies,
    tool: overrides.tool ?? { execute: async () => 'ok' },
  };
}

// info AC-01: register/deregister/getAll 基本操作
describe('ToolRegistry 基本 CRUD', () => {
  let reg: ToolRegistry;

  beforeEach(() => {
    reg = new ToolRegistry();
  });

  // info 测试用例 1: register + getAll 返回注册工具
  it('register 后 getAll 应返回已注册的工具', () => {
    const entry = createEntry({ name: 'tool_a' });
    reg.register(entry);

    const all = reg.getAll();
    expect(all).toHaveLength(1);
    expect(all[0].name).toBe('tool_a');
  });

  // info 测试用例 2: 同名注册覆盖
  it('同名 register 应覆盖旧条目', () => {
    const entry1 = createEntry({ name: 'tool_a', description: 'first' });
    const entry2 = createEntry({ name: 'tool_a', description: 'second' });

    reg.register(entry1);
    reg.register(entry2);

    const all = reg.getAll();
    expect(all).toHaveLength(1);
    expect(all[0].description).toBe('second');
  });

  // info 测试用例 3: deregister 删除已注册工具
  it('deregister 应删除已注册工具', () => {
    reg.register(createEntry({ name: 'tool_a' }));
    expect(reg.size).toBe(1);

    const deleted = reg.deregister('tool_a');
    expect(deleted).toBe(true);
    expect(reg.size).toBe(0);
    expect(reg.has('tool_a')).toBe(false);
  });

  // info 测试用例 4: deregister 不存在的工具返回 false
  it('deregister 不存在的工具应返回 false', () => {
    const result = reg.deregister('nonexistent');
    expect(result).toBe(false);
  });
});

// info AC-02: getAll 过滤功能
describe('ToolRegistry getAll 过滤', () => {
  let reg: ToolRegistry;

  beforeEach(() => {
    reg = new ToolRegistry();
    reg.register(createEntry({ name: 'web__search', namespace: 'web' }));
    reg.register(createEntry({ name: 'web__fetch', namespace: 'web' }));
    reg.register(createEntry({ name: 'kb__list', namespace: 'kb' }));
  });

  // info 测试用例 5: namespace 过滤
  it('getAll 按 namespace 过滤应只返回指定命名空间的工具', () => {
    const webTools = reg.getAll({ namespace: 'web' });
    expect(webTools).toHaveLength(2);
    expect(webTools.every((t) => t.namespace === 'web')).toBe(true);

    const kbTools = reg.getAll({ namespace: 'kb' });
    expect(kbTools).toHaveLength(1);
    expect(kbTools.every((t) => t.namespace === 'kb')).toBe(true);
  });

  // info 测试用例 6: query 模糊匹配
  it('getAll 按 query 过滤应模糊匹配名称和描述', () => {
    const searchResults = reg.getAll({ query: 'search' });
    expect(searchResults).toHaveLength(1);
    expect(searchResults.map((t) => t.name).sort()).toEqual(['web__search']);

    const listResults = reg.getAll({ query: 'list' });
    expect(listResults).toHaveLength(1);
    expect(listResults[0].name).toBe('kb__list');
  });

  // info 测试用例 7: getAll 结果按名称排序
  it('getAll 结果应按名称字母序排列', () => {
    const all = reg.getAll();
    const names = all.map((t) => t.name);
    const sorted = [...names].sort();
    expect(names).toEqual(sorted);
  });
});

// info AC-03: selectActive 作用域过滤
describe('ToolRegistry selectActive', () => {
  let reg: ToolRegistry;

  beforeEach(() => {
    reg = new ToolRegistry();

    // info web 工具：全 Feature 可见
    reg.register(createEntry({
      name: 'web__search',
      namespace: 'web',
      applies: () => true,
    }));

    // info kb 工具：仅 desktop/system 可见
    reg.register(createEntry({
      name: 'kb__list',
      namespace: 'kb',
      applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    }));

    // info 无 applies：默认全可见
    reg.register(createEntry({
      name: 'sample__tool',
      namespace: 'builtin',
    }));
  });

  // info 测试用例 8: Edge scope 不显示 kb 工具
  it('Edge scope 应不包含 kb 命名空间工具', () => {
    const edgeScope: ToolApplyScope = { featureType: 'edge' };
    const active = reg.selectActive(edgeScope);
    const names = active.map((t) => t.name);

    expect(names).toContain('web__search');
    expect(names).toContain('sample__tool');
    expect(names).not.toContain('kb__list');
  });

  // info 测试用例 9: Desktop scope 包含 kb 工具
  it('Desktop scope 应包含 kb 命名空间工具', () => {
    const desktopScope: ToolApplyScope = { featureType: 'desktop' };
    const active = reg.selectActive(desktopScope);
    const names = active.map((t) => t.name);

    expect(names).toContain('web__search');
    expect(names).toContain('kb__list');
    expect(names).toContain('sample__tool');
  });

  // info 测试用例 10: applies 抛异常 → fail-closed
  it('applies 抛异常时应视为不活跃（fail-closed）', () => {
    reg.register(createEntry({
      name: 'faulty_tool',
      namespace: 'test',
      applies: () => { throw new Error('boom'); },
    }));

    const scope: ToolApplyScope = { featureType: 'edge' };
    const active = reg.selectActive(scope);
    expect(active.find((t) => t.name === 'faulty_tool')).toBeUndefined();
  });
});

// info AC-04: getByNamespace 分组
describe('ToolRegistry getByNamespace', () => {
  let reg: ToolRegistry;

  beforeEach(() => {
    reg = new ToolRegistry();
    reg.register(createEntry({ name: 'tool_a', namespace: 'ns1' }));
    reg.register(createEntry({ name: 'tool_b', namespace: 'ns1' }));
    reg.register(createEntry({ name: 'tool_c', namespace: 'ns2' }));
  });

  it('getByNamespace 应按命名空间分组返回', () => {
    const grouped = reg.getByNamespace();

    expect(grouped.size).toBe(2);
    expect(grouped.get('ns1')).toHaveLength(2);
    expect(grouped.get('ns2')).toHaveLength(1);
  });
});

// info AC-05: registerAll / clear / size
describe('ToolRegistry 批量操作', () => {
  it('registerAll 应批量注册', () => {
    const reg = new ToolRegistry();
    const entries = [
      createEntry({ name: 'a' }),
      createEntry({ name: 'b' }),
      createEntry({ name: 'c' }),
    ];

    reg.registerAll(entries);
    expect(reg.size).toBe(3);
  });

  it('clear 应清空所有条目', () => {
    const reg = new ToolRegistry();
    reg.register(createEntry({ name: 'a' }));
    reg.register(createEntry({ name: 'b' }));

    reg.clear();
    expect(reg.size).toBe(0);
    expect(reg.getAll()).toHaveLength(0);
  });

  it('getByName 应精确查找', () => {
    const reg = new ToolRegistry();
    reg.register(createEntry({ name: 'unique_tool' }));

    const found = reg.getByName('unique_tool');
    expect(found).toBeDefined();
    expect(found?.name).toBe('unique_tool');

    const notFound = reg.getByName('nonexistent');
    expect(notFound).toBeUndefined();
  });
});
