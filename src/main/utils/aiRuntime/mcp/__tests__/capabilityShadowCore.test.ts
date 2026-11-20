/**
 * capabilityShadowCore 测试 — provider 优先级插序 + 去重 shadow 三态
 */
import {
  aggregateCapabilityItems,
  insertProviderByPriority,
  isEquivalentMcpServerEntry,
  type CapabilityProviderInput,
  type ShadowedCapabilityItem,
} from '../capabilityShadowCore';

/** 测试条目形状 */
interface TestItem {
  name: string;
  content?: string;
}

/** 按 keyOf 结果构造输入 provider */
function provider(id: string, priority: number, items: TestItem[]): CapabilityProviderInput<TestItem> {
  return { id, displayName: id, priority, items };
}

describe('insertProviderByPriority', () => {
  it('按优先级最高先插（首个更低优先级位置前插入）', () => {
    const list = [
      { id: 'b', priority: 5 },
      { id: 'c', priority: 1 },
    ];
    const next = insertProviderByPriority(list, { id: 'a', priority: 9 });
    expect(next.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('同优先级保持既有序（后插者排同级尾部）', () => {
    const list = [
      { id: 'a', priority: 5 },
      { id: 'b', priority: 1 },
    ];
    const next = insertProviderByPriority(list, { id: 'x', priority: 5 });
    expect(next.map((p) => p.id)).toEqual(['a', 'x', 'b']);
  });

  it('最低优先级追加尾部；原列表不被修改', () => {
    const list = [{ id: 'a', priority: 5 }];
    const next = insertProviderByPriority(list, { id: 'z', priority: 0 });
    expect(next.map((p) => p.id)).toEqual(['a', 'z']);
    expect(list.map((p) => p.id)).toEqual(['a']);
  });
});

describe('aggregateCapabilityItems · key shadow', () => {
  it('同名条目先见者存活，后者标记 _shadowed', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [
        provider('high', 10, [{ name: 'srv' }]),
        provider('low', 1, [{ name: 'srv' }]),
      ],
      keyOf: (item) => item.name,
    });
    expect(result.survivors).toHaveLength(1);
    expect(result.survivors[0]._source.providerId).toBe('high');
    expect(result.shadowed).toHaveLength(1);
    expect(result.shadowed[0]._shadowed).toBe(true);
    expect(result.shadowed[0]._source.providerId).toBe('low');
  });

  it('key 缺失条目不去重直接存活', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [provider('p', 1, [{ name: '' }])],
      keyOf: () => undefined,
    });
    expect(result.survivors).toHaveLength(1);
    expect(result.shadowed).toHaveLength(0);
  });
});

describe('aggregateCapabilityItems · suppressed 占 key', () => {
  it('高优先级 suppressed 条目不存活但占据 key，低优先级同名被标记 shadowed', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [
        provider('builtin', 10, [{ name: 'srv' }]),
        provider('workspace', 1, [{ name: 'srv' }]),
      ],
      keyOf: (item) => item.name,
      suppress: (item, providerMeta) => providerMeta.providerId === 'builtin' && item.name === 'srv',
    });
    // suppressed 条目不存活
    expect(result.survivors).toHaveLength(0);
    // 两个条目都不存活：suppressed 一条 + 被 shadow 的低优先级一条
    expect(result.suppressed).toHaveLength(1);
    expect(result.shadowed).toHaveLength(1);
    expect(result.shadowed[0]._shadowed).toBe(true);
  });

  it('suppressed 条目不产生等价 shadow（equivalence 不扩散）', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [
        provider('builtin', 10, [{ name: 'a', content: 'same' }]),
        provider('other', 1, [{ name: 'b', content: 'same' }]),
      ],
      keyOf: (item) => item.name,
      equivalent: (left, right) => left.content === right.content,
      suppress: (item, providerMeta) => providerMeta.providerId === 'builtin',
    });
    // suppressed 未存活且未等价遮蔽 b：b 正常存活
    expect(result.survivors).toHaveLength(1);
    expect(result.survivors[0].name).toBe('b');
    expect(result.survivors[0]._shadowed).toBeUndefined();
  });
});

describe('aggregateCapabilityItems · equivalence shadow', () => {
  it('不同 key 但内容等价：先见者存活，后者标记 _shadowed', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [
        provider('high', 10, [{ name: 'a', content: 'same' }]),
        provider('low', 1, [{ name: 'b', content: 'same' }]),
      ],
      keyOf: (item) => item.name,
      equivalent: (left, right) => left.content === right.content,
    });
    expect(result.survivors).toHaveLength(1);
    expect(result.survivors[0].name).toBe('a');
    expect(result.shadowed).toHaveLength(1);
    expect(result.shadowed[0].name).toBe('b');
    expect(result.shadowed[0]._shadowed).toBe(true);
  });

  it('内容不等价的不同 key 条目互不影响', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [
        provider('high', 10, [{ name: 'a', content: 'x' }]),
        provider('low', 1, [{ name: 'b', content: 'y' }]),
      ],
      keyOf: (item) => item.name,
      equivalent: (left, right) => left.content === right.content,
    });
    expect(result.survivors).toHaveLength(2);
    expect(result.shadowed).toHaveLength(0);
  });
});

describe('aggregateCapabilityItems · disabled 行', () => {
  it('disabled 条目不占 key 不等价遮蔽，但可被先前启用条目标记 shadowed', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [
        provider('high', 10, [{ name: 'a', content: 'same' }]),
        provider('low', 1, [{ name: 'a2', content: 'same' }]),
      ],
      keyOf: (item) => item.name,
      equivalent: (left, right) => left.content === right.content,
      isDisabled: (item) => item.name === 'a2',
    });
    // disabled 行不存活于 survivors，仅作为观测行保留（shadowed 标记）
    expect(result.survivors).toHaveLength(1);
    expect(result.disabled).toHaveLength(1);
    expect(result.disabled[0]._shadowed).toBe(true);
  });
});

describe('isEquivalentMcpServerEntry', () => {
  it('stdio 连接内容一致判等价（忽略名称与来源）', () => {
    expect(
      isEquivalentMcpServerEntry({
        name: 'a',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'server'],
        env: { KEY: 'v' },
        headers: {},
        configPath: '.mcp.json',
      }, {
        name: 'b',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'server'],
        env: { KEY: 'v' },
        headers: {},
        configPath: '.claude/mcp.json',
      }),
    ).toBe(true);
  });

  it('远程地址或参数差异判不等价', () => {
    expect(
      isEquivalentMcpServerEntry({
        name: 'a',
        transport: 'streamableHttp',
        args: [],
        env: {},
        baseUrl: 'https://x',
        headers: {},
        configPath: '.mcp.json',
      }, {
        name: 'b',
        transport: 'streamableHttp',
        args: [],
        env: {},
        baseUrl: 'https://y',
        headers: {},
        configPath: '.mcp.json',
      }),
    ).toBe(false);
  });

  it('环境变量差异判不等价', () => {
    expect(
      isEquivalentMcpServerEntry({
        name: 'a',
        transport: 'stdio',
        command: 'npx',
        args: [],
        env: { K: '1' },
        headers: {},
        configPath: '.mcp.json',
      }, {
        name: 'b',
        transport: 'stdio',
        command: 'npx',
        args: [],
        env: { K: '2' },
        headers: {},
        configPath: '.mcp.json',
      }),
    ).toBe(false);
  });
});

describe('aggregateCapabilityItems · MCP 发现集成形状', () => {
  it('源元数据随条目透出', () => {
    const result = aggregateCapabilityItems<TestItem>({
      providers: [provider('workspace', 1, [{ name: 'srv' }])],
      keyOf: (item) => item.name,
    });
    const item: ShadowedCapabilityItem<TestItem> | undefined = result.survivors[0];
    expect(item?._source).toEqual({ providerId: 'workspace', providerName: 'workspace', priority: 1 });
  });
});
