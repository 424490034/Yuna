/**
 * @jest-environment node
 */
// info capabilityAllowlist 测试 — 验证 skills 白名单匹配、MCP 白名单与显式技能合并语义

import {
  filterSkillsByAllowlist,
  isMcpServerAllowed,
  mergeExplicitSkills,
  parseStringList,
  compileSkillPattern,
} from '../capabilityAllowlist';

// info 构造测试技能条目
function skill(name: string, slug?: string): { name: string; slug?: string } {
  return slug ? { name, slug } : { name };
}

describe('compileSkillPattern', () => {
  it('精确名匹配自身', () => {
    expect(compileSkillPattern('demo').test('demo')).toBe(true);
    expect(compileSkillPattern('demo').test('demo2')).toBe(false);
  });

  it('* 匹配非斜杠任意串，? 匹配单字符', () => {
    expect(compileSkillPattern('edge-*').test('edge-browser')).toBe(true);
    expect(compileSkillPattern('edge-*').test('desktop-browser')).toBe(false);
    expect(compileSkillPattern('a?c').test('abc')).toBe(true);
    expect(compileSkillPattern('a?c').test('abbc')).toBe(false);
  });

  it('转义正则特殊字符', () => {
    expect(compileSkillPattern('a.b').test('a.b')).toBe(true);
    expect(compileSkillPattern('a.b').test('axb')).toBe(false);
  });
});

describe('parseStringList', () => {
  it('未声明返回 undefined', () => {
    expect(parseStringList(undefined)).toBeUndefined();
    expect(parseStringList(null)).toBeUndefined();
    expect(parseStringList(123)).toBeUndefined();
  });

  it('数组去空白与空项', () => {
    expect(parseStringList([' a ', '', 'b'])).toEqual(['a', 'b']);
  });

  it('逗号分隔字符串拆分', () => {
    expect(parseStringList('a, b ,,c')).toEqual(['a', 'b', 'c']);
  });
});

describe('filterSkillsByAllowlist', () => {
  const skills = [skill('edge-browser', 'edge-browser'), skill('desktop-shell', 'desktop-shell'), skill('general', 'general')];

  it('undefined 放行全部', () => {
    expect(filterSkillsByAllowlist(skills, undefined)).toHaveLength(3);
  });

  it('空数组不放行任何', () => {
    expect(filterSkillsByAllowlist(skills, [])).toEqual([]);
  });

  it('名称精确匹配', () => {
    expect(filterSkillsByAllowlist(skills, ['general']).map((s) => s.name)).toEqual(['general']);
  });

  it('通配匹配多个', () => {
    expect(filterSkillsByAllowlist(skills, ['edge-*']).map((s) => s.name)).toEqual(['edge-browser']);
  });

  it('slug 命中同样允许', () => {
    const withNameOnly = [skill('展示名', 'edge-runner')];
    expect(filterSkillsByAllowlist(withNameOnly, ['edge-*'])).toHaveLength(1);
  });
});

describe('isMcpServerAllowed', () => {
  it('undefined 继承全部', () => {
    expect(isMcpServerAllowed(undefined, 'anything')).toBe(true);
  });

  it('空数组禁止全部', () => {
    expect(isMcpServerAllowed([], 'server-a')).toBe(false);
  });

  it('非空按白名单允许', () => {
    expect(isMcpServerAllowed(['server-a'], 'server-a')).toBe(true);
    expect(isMcpServerAllowed(['server-a'], 'server-b')).toBe(false);
  });
});

describe('mergeExplicitSkills', () => {
  const discovered = [skill('demo', 'demo'), skill('other', 'other')];

  it('无显式技能时返回发现的副本', () => {
    const merged = mergeExplicitSkills(discovered, []);
    expect(merged).toEqual(discovered);
    expect(merged).not.toBe(discovered);
  });

  it('同名显式技能替换发现项', () => {
    const replaced = [{ name: 'demo', slug: 'demo', enabled: true }];
    const merged = mergeExplicitSkills(
      [{ name: 'demo', slug: 'demo', enabled: false }, { name: 'other', slug: 'other', enabled: true }],
      replaced,
    );
    expect(merged.find((s) => s.slug === 'demo')?.enabled).toBe(true);
    expect(merged).toHaveLength(2);
  });

  it('显式技能追加在发现项之后', () => {
    const merged = mergeExplicitSkills(discovered, [skill('brand-new', 'brand-new')]);
    expect(merged.map((s) => s.name)).toEqual(['demo', 'other', 'brand-new']);
  });
});
