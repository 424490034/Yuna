// info builtinRules 单测：内置规则 frontmatter 解析、触发字段与 scope 归一
import {
  buildBuiltinRuleUrlMetas,
  getBuiltinRules,
  parseBuiltinRuleMarkdown,
} from '../builtinRules';

describe('builtinRules 内置规则集', () => {
  it('解析出 27 条内置规则且按名排序', () => {
    const rules = getBuiltinRules();
    expect(rules).toHaveLength(27);
    const names = rules.map((rule) => rule.name);
    expect(names).toEqual([...names].sort());
  });

  it('全部规则来源为 builtin-defaults 最低优先级 provider', () => {
    for (const rule of getBuiltinRules()) {
      expect(rule._source.provider).toBe('builtin-defaults');
      expect(rule._source.path).toBe(`builtin-rules/${rule.name}.md`);
    }
  });

  it('ts-no-any：单行正则条件、工具 scope 与 interruptMode 解析正确', () => {
    const rule = getBuiltinRules().find((item) => item.name === 'ts-no-any');
    expect(rule).toBeDefined();
    expect(rule?.condition).toEqual([': any|as any']);
    expect(rule?.scope).toEqual([
      'tool:edit(*.ts)',
      'tool:edit(*.tsx)',
      'tool:write(*.ts)',
      'tool:write(*.tsx)',
    ]);
    expect(rule?.interruptMode).toBe('never');
    expect(rule?.description).toContain('Never use `any`');
    // info 正文剥离 frontmatter：保留规则正文、不残留 frontmatter 分隔行
    expect(rule?.content).toContain('Never use `: any` or `as any`');
    expect(rule?.content.startsWith('---')).toBe(false);
  });

  it('块序列条件保留全部条目（go-exp-promoted 两条导入正则）', () => {
    const rule = getBuiltinRules().find((item) => item.name === 'go-exp-promoted');
    expect(rule?.condition).toEqual(['"golang.org/x/exp/slices"', '"golang.org/x/exp/maps"']);
  });

  it('astCondition 块序列解析（go-bench-loop 仅结构条件）', () => {
    const rule = getBuiltinRules().find((item) => item.name === 'go-bench-loop');
    expect(rule?.condition).toBeUndefined();
    expect(rule?.astCondition).toHaveLength(1);
    expect(rule?.astCondition?.[0]).toContain('*testing.B');
  });

  it('花括号扩展开关不被 scope 逗号切分破坏（ts-redundant-clear-guard）', () => {
    const rule = getBuiltinRules().find((item) => item.name === 'ts-redundant-clear-guard');
    expect(rule?.scope).toEqual([
      'tool:edit(*.{ts,tsx,js,jsx,mts,cts,mjs,cjs})',
      'tool:write(*.{ts,tsx,js,jsx,mts,cts,mjs,cjs})',
    ]);
    expect(rule?.astCondition?.length).toBeGreaterThan(10);
  });
});

describe('builtinRules rule:// 元数据', () => {
  it('默认暴露全部内置规则（未知设置按启用处理）', () => {
    expect(buildBuiltinRuleUrlMetas(undefined)).toHaveLength(27);
    expect(buildBuiltinRuleUrlMetas({})).toHaveLength(27);
  });

  it('builtinRules=false 时整体剔除', () => {
    expect(buildBuiltinRuleUrlMetas({ builtinRules: false })).toEqual([]);
  });

  it('disabledRules 命中项剔除（含空白裁剪）', () => {
    const metas = buildBuiltinRuleUrlMetas({ disabledRules: ['ts-no-any', ' ts-bare-catch '] });
    expect(metas).toHaveLength(25);
    const names = metas.map((meta) => meta.name);
    expect(names).not.toContain('ts-no-any');
    expect(names).not.toContain('ts-bare-catch');
  });

  it('元数据携带正文与描述（可经 rule:// 读取）', () => {
    const meta = buildBuiltinRuleUrlMetas({}).find((item) => item.name === 'ts-no-any');
    expect(meta?.content).toContain('Never use `: any`');
    expect(meta?.description).toContain('Never use `any`');
    // info 内置规则无源文件：不携带 filePath（locate 返回 null）
    expect('filePath' in (meta ?? {})).toBe(false);
  });
});

describe('builtinRules 单条解析', () => {
  it('无任何触发字段返回 null', () => {
    const content = ['---', 'description: 仅说明', '---', '正文'].join('\n');
    expect(parseBuiltinRuleMarkdown('plain', content)).toBeNull();
  });

  it('单引号条件与块序列均可解析', () => {
    const content = [
      '---',
      "description: '引号描述'",
      "condition: 'runtime\\.SetFinalizer'",
      'astCondition:',
      '  - "for $I := 0; $I < $N; $I++ { $$$BODY }"',
      'scope: "tool:edit(*.go), tool:write(*.go)"',
      'interruptMode: never',
      'repeatMode: after-gap',
      '---',
      '',
      '规则正文',
    ].join('\n');
    const rule = parseBuiltinRuleMarkdown('sample', content);
    expect(rule).not.toBeNull();
    expect(rule?.description).toBe('引号描述');
    expect(rule?.condition).toEqual(['runtime\\.SetFinalizer']);
    expect(rule?.astCondition).toEqual(['for $I := 0; $I < $N; $I++ { $$$BODY }']);
    expect(rule?.scope).toEqual(['tool:edit(*.go)', 'tool:write(*.go)']);
    expect(rule?.interruptMode).toBe('never');
    expect(rule?.repeatMode).toBe('after-gap');
    expect(rule?.content).toBe('规则正文');
  });
});
