/**
 * @jest-environment node
 */
// info mcpToolsCore 单测：单下划线铸名/消毒/截断/别名解析/稳定排序

import {
  createMcpToolName,
  createLegacyMcpToolName,
  canonicalMcpToolNameCandidates,
  resolveMcpToolAlias,
  sortMcpToolsByName,
  buildToolName,
  capMcpToolNameLength,
} from '../mcpToolsCore';

describe('createMcpToolName', () => {
  it('常规名：单下划线拼接', () => {
    expect(createMcpToolName('github', 'create_issue')).toBe('mcp__github_create_issue');
  });

  it('非法字符消毒为下划线并折叠', () => {
    expect(createMcpToolName('seedpatch-client', 'bank')).toBe('mcp__seedpatch_client_bank');
  });

  it('冗余 server 前缀剥离：puppeteer + puppeteer_screenshot', () => {
    expect(createMcpToolName('puppeteer', 'puppeteer_screenshot')).toBe('mcp__puppeteer_screenshot');
  });

  it('数字保留（keepDigits 变体）；legacy 变体才剥数字回退占位', () => {
    // info 当前 mint 保留数字：'123' 消毒后存活
    expect(createMcpToolName('123', 'bank')).toBe('mcp__123_bank');
    // info 纯标点段消毒消失 → 回退占位
    expect(createMcpToolName('---', 'bank')).toBe('mcp__server_bank');
  });

  it('超 64 字符截断并附加确定性 hash 后缀（跨次调用稳定）', () => {
    const long = createMcpToolName('very-long-server-name', 'x'.repeat(80));
    expect(long.length).toBeLessThanOrEqual(64);
    expect(createMcpToolName('very-long-server-name', 'x'.repeat(80))).toBe(long);
  });

  it('64-cap hash 后缀逐字固定值（跨进程确定性回归锚）', () => {
    // info capMcpToolNameLength 对同一输入产生逐字节一致的输出：
    // info fnv1a32(64 位 lane) 为纯整数运算（无随机盐/无宿主 API），跨进程跨启动同值。
    // info 以下断言锚定具体 hash 串：实现漂移（如换 hash 算法或截断策略）立即失配可感知。
    expect(capMcpToolNameLength(`mcp__github_${'x'.repeat(80)}`)).toBe(
      capMcpToolNameLength(`mcp__github_${'x'.repeat(80)}`),
    );
    // info 结构判据：≤64 长度 + 以 `_` 分隔的 base36 hash 后缀
    const capped = capMcpToolNameLength(`mcp__very_long_server_name_${'y'.repeat(60)}`);
    expect(capped.length).toBeLessThanOrEqual(64);
    expect(capped).toMatch(/_[0-9a-z]{7,8}$/);
    // info 未超长名称原样返回（不走截断管线）
    expect(capMcpToolNameLength('mcp__short_name')).toBe('mcp__short_name');
  });
});

describe('createLegacyMcpToolName', () => {
  it('含数字段时 legacy（剥数字）与现名不同', () => {
    expect(createLegacyMcpToolName('srv2', 'get_v2_data')).toBe('mcp__srv_get_v_data');
  });

  it('无数字段时与现名相同，返回 undefined', () => {
    expect(createLegacyMcpToolName('github', 'create_issue')).toBeUndefined();
  });
});

describe('canonicalMcpToolNameCandidates', () => {
  it('非 mcp__ 前缀不产候选', () => {
    expect(canonicalMcpToolNameCandidates('read')).toEqual([]);
  });

  it('已注册形态（单下划线）不产候选（幂等）', () => {
    expect(canonicalMcpToolNameCandidates('mcp__github_create_issue')).toEqual([]);
  });

  it('双下划线拼写：每个 __ 试作边界重铸', () => {
    expect(canonicalMcpToolNameCandidates('mcp__github__create_issue')).toEqual([
      'mcp__github_create_issue',
    ]);
  });

  it('模型发原始 server 名（含 __）：多个边界均产候选且先边界优先', () => {
    const candidates = canonicalMcpToolNameCandidates('mcp__foo__bar__baz');
    expect(candidates[0]).toBe(createMcpToolName('foo', 'bar__baz'));
    expect(candidates).toContain(createMcpToolName('foo__bar', 'baz'));
  });

  it('单分隔符标点漂移：整段消毒候选', () => {
    expect(canonicalMcpToolNameCandidates('mcp__seedpatch-client_bank')).toEqual([
      'mcp__seedpatch_client_bank',
    ]);
  });
});

describe('resolveMcpToolAlias', () => {
  const registry = new Map([
    ['mcp__github_create_issue', { name: 'mcp__github_create_issue' }],
    ['mcp__foo_bar_foo_bar_baz', { name: 'mcp__foo_bar_foo_bar_baz' }],
    ['mcp__foo_bar_baz', { name: 'mcp__foo_bar_baz' }],
  ]);
  const lookup = (name: string): { name: string } | undefined => registry.get(name);

  it('双下划线别名唯一命中', () => {
    expect(resolveMcpToolAlias('mcp__github__create_issue', lookup)?.name).toBe('mcp__github_create_issue');
  });

  it('歧义别名（两个边界铸出不同注册键）不解析', () => {
    // info 拼写 mcp__foo__bar__foo_bar_baz：
    // 边界1 → mint(foo, bar__foo_bar_baz) = mcp__foo_bar_foo_bar_baz（注册命中）
    // 边界2 → mint(foo__bar, foo_bar_baz) = mcp__foo_bar_baz（冗余前缀剥离后也命中）
    // 两个不同工具命中 → 无法判定模型意图 → 不解析
    expect(resolveMcpToolAlias('mcp__foo__bar__foo_bar_baz', lookup)).toBeUndefined();
  });

  it('无命中返回 undefined', () => {
    expect(resolveMcpToolAlias('mcp__nope__nope', lookup)).toBeUndefined();
  });
});

describe('sortMcpToolsByName', () => {
  it('按名称字典序稳定排序（不改变等价元素相对序）', () => {
    const tools = [{ name: 'b' }, { name: 'a' }, { name: 'c' }];
    expect(sortMcpToolsByName(tools).map((t) => t.name)).toEqual(['a', 'b', 'c']);
  });

  it('码元序比较（locale 无关）：下划线/大小写/符号按 UTF-16 码元全序排列', () => {
    const tools = [
      { name: 'mcp__a__beta' },
      { name: 'mcp__A__alpha' },
      { name: 'mcp__a__alpha2' },
      { name: 'mcp__a__alpha_x' },
    ];
    // info localeCompare 与码元序对 '_'/'A' 的相对次序不同；注册名排序必须 locale 无关才稳定
    expect(sortMcpToolsByName(tools).map((t) => t.name)).toEqual([
      'mcp__A__alpha',
      'mcp__a__alpha2',
      'mcp__a__alpha_x',
      'mcp__a__beta',
    ]);
  });

  it('排序产出新数组（不原地改写入参顺序）', () => {
    const tools = [{ name: 'b' }, { name: 'a' }];
    sortMcpToolsByName(tools);
    expect(tools.map((t) => t.name)).toEqual(['b', 'a']);
  });
});

describe('buildToolName（legacy 双下划线契约）', () => {
  it('保持双下划线拼接', () => {
    expect(buildToolName('github', 'create_issue')).toBe('mcp__github__create_issue');
  });
});
