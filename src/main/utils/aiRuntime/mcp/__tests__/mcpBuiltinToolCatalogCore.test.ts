// info 内置 MCP 工具目录缓存核心测试
// info 覆盖：读写副本、空列表移除、容量上限、活跃集合收敛

import { createBuiltinToolCatalog } from '../mcpBuiltinToolCatalogCore';
import type { McpTool } from '../types';

// info 构造测试工具
function buildTool(name: string): McpTool {
  return {
    name,
    description: name,
    inputSchema: { type: 'object', properties: {} },
    serverId: 'builtin.a',
    serverName: 'a',
  };
}

describe('createBuiltinToolCatalog', () => {
  it('写入后可读取且返回副本，外部修改不影响内部快照', () => {
    const catalog = createBuiltinToolCatalog();
    catalog.set('builtin.a', [buildTool('one')]);

    const first = catalog.get('builtin.a');
    first.push(buildTool('injected'));

    expect(catalog.get('builtin.a')).toHaveLength(1);
    expect(catalog.get('missing')).toEqual([]);
  });

  it('空列表视为移除该 server 快照', () => {
    const catalog = createBuiltinToolCatalog();
    catalog.set('builtin.a', [buildTool('one')]);
    catalog.set('builtin.a', []);

    expect(catalog.get('builtin.a')).toEqual([]);
    expect(catalog.size()).toBe(0);
  });

  it('单 server 工具数量受上限约束', () => {
    const catalog = createBuiltinToolCatalog({ maxToolsPerServer: 2 });
    catalog.set('builtin.a', [
      buildTool('one'),
      buildTool('two'),
      buildTool('three'),
    ]);

    expect(catalog.get('builtin.a').map((tool) => tool.name)).toEqual([
      'one',
      'two',
    ]);
  });

  it('server 数量受上限约束并淘汰最旧条目', () => {
    const catalog = createBuiltinToolCatalog({ maxServers: 2 });
    catalog.set('builtin.a', [buildTool('one')]);
    catalog.set('builtin.b', [buildTool('two')]);
    catalog.set('builtin.c', [buildTool('three')]);

    expect(catalog.get('builtin.a')).toEqual([]);
    expect(catalog.get('builtin.b')).toHaveLength(1);
    expect(catalog.get('builtin.c')).toHaveLength(1);
    expect(catalog.size()).toBe(2);
  });

  it('按活跃集合收敛后不再暴露已移除 server', () => {
    const catalog = createBuiltinToolCatalog();
    catalog.set('builtin.a', [buildTool('one')]);
    catalog.set('builtin.b', [buildTool('two')]);

    catalog.reconcile(['builtin.b']);

    expect(catalog.get('builtin.a')).toEqual([]);
    expect(catalog.get('builtin.b')).toHaveLength(1);
  });

  it('清空后不保留任何快照', () => {
    const catalog = createBuiltinToolCatalog();
    catalog.set('builtin.a', [buildTool('one')]);
    catalog.clear();

    expect(catalog.size()).toBe(0);
    expect(catalog.get('builtin.a')).toEqual([]);
  });
});

export {};
