/**
 * installedSkillsBridge 单测：已安装技能系统提示词片段桥接层。
 * 断言：非 inline_body 技能索引化（<skills> 一行一条 + MUST read 指引）、
 * inline_body 技能保留全文注入（质量契约型绕过按需读取）、空集/全空正文零输出。
 */
import { buildSkillsIndexFragment, type BridgeSkill } from '../installedSkillsBridge';
import { buildHintKey } from '../../ide/chat/skillRoutingHintCore';

/** 构造技能条目 */
function makeSkill(overrides: Partial<BridgeSkill> & { slug: string; name: string }): BridgeSkill {
  return {
    description: '',
    systemPromptFragment: '正文',
    enabled: true,
    source: 'installed',
    checksum: '00000000',
    ...overrides,
  };
}

describe('buildSkillsIndexFragment 技能索引桥接', () => {
  it('空集与全部禁用时零输出', () => {
    expect(buildSkillsIndexFragment([])).toBe('');
    expect(buildSkillsIndexFragment([makeSkill({ slug: 'a', name: 'a', enabled: false })])).toBe('');
    expect(buildSkillsIndexFragment([makeSkill({ slug: 'a', name: 'a', systemPromptFragment: '' })])).toBe('');
  });

  it('非 inline_body 技能索引化：<skills> 一行一条 + MUST read 指引，不含正文', () => {
    const out = buildSkillsIndexFragment([
      makeSkill({ slug: 'alpha', name: 'alpha', description: 'A 描述', systemPromptFragment: 'A 正文' }),
      makeSkill({ slug: 'beta', name: 'beta', description: 'B 描述', systemPromptFragment: 'B 正文' }),
    ]);
    expect(out).toContain('MUST');
    // info S8 契约句逐字等价：MUST read `skill://<name>` first.
    expect(out).toContain('Matching skill → MUST read `skill://<name>` first.');
    expect(out).toContain('<skills>');
    expect(out).toContain('- alpha: A 描述');
    expect(out).toContain('- beta: B 描述');
    // info 索引化：正文不进 system 恒定前缀
    expect(out).not.toContain('A 正文');
    expect(out).not.toContain('B 正文');
  });

  it('inline_body 技能保留全文注入（质量契约型）', () => {
    const out = buildSkillsIndexFragment([
      makeSkill({ slug: 'dyn', name: 'dyn', description: 'D', inlineBody: true, systemPromptFragment: '契约正文' }),
    ]);
    expect(out).toContain('<!-- SKILL: dyn (dyn) -->');
    expect(out).toContain('契约正文');
  });

  it('混合清单：索引段在前、inline_body 全文段在后', () => {
    const out = buildSkillsIndexFragment([
      makeSkill({ slug: 'dyn', name: 'dyn', description: 'D', inlineBody: true, systemPromptFragment: '契约正文' }),
      makeSkill({ slug: 'idx', name: 'idx', description: 'I', systemPromptFragment: '索引正文' }),
    ]);
    expect(out.indexOf('<skills>')).toBeGreaterThan(-1);
    expect(out.indexOf('契约正文')).toBeGreaterThan(out.indexOf('</skills>'));
  });
});

describe('buildSkillsIndexFragment 路由提示收敛', () => {
  it('长描述按 preview 预算截断（不再按 200 字符硬截）', () => {
    const longDesc = Array.from({ length: 80 }, (_, index) => `w${index} `).join('');
    const out = buildSkillsIndexFragment([
      makeSkill({ slug: 'long', name: 'long', description: longDesc }),
    ]);
    const line = out.split('\n').find((item) => item.startsWith('- long:')) ?? '';
    expect(line.length).toBeLessThanOrEqual(110);
    expect(line).not.toContain('w75 ');
  });

  it('传入路由提示缓存时使用压缩结果（≤160）', () => {
    const longDesc = 'a'.repeat(300);
    const hints = new Map([[buildHintKey('demo', longDesc), '压缩后的路由提示']]);
    const out = buildSkillsIndexFragment(
      [makeSkill({ slug: 'demo', name: 'demo', description: longDesc })],
      hints,
    );
    expect(out).toContain('- demo: 压缩后的路由提示');
  });
});
