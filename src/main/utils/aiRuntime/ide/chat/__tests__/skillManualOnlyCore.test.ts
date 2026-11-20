import {
  applyManualSkillPatterns,
  isManualOnlySkill,
  normalizeManualSkillPatterns,
} from '../skillManualOnlyCore';
import type { AgentPrepSkill } from '../agentMessagePrepCore';
import { renderSkillsIndexBlock } from '../systemPromptGovernanceCore';

describe('normalizeManualSkillPatterns', () => {
  it('仅保留非空字符串并去除首尾空白', () => {
    expect(normalizeManualSkillPatterns([' alpha ', '', 1, null, ' ns/* '])).toEqual([
      'alpha',
      'ns/*',
    ]);
  });

  it('非数组输入返回空名单', () => {
    expect(normalizeManualSkillPatterns(undefined)).toEqual([]);
    expect(normalizeManualSkillPatterns('alpha')).toEqual([]);
  });
});

describe('isManualOnlySkill', () => {
  it('按 slug 与展示名匹配，忽略大小写', () => {
    expect(isManualOnlySkill({ slug: 'alpha' }, ['ALPHA'])).toBe(true);
    expect(isManualOnlySkill({ slug: 'alpha', name: 'Alpha Skill' }, ['alpha*'])).toBe(true);
  });

  it('命名空间名可经通配匹配', () => {
    expect(isManualOnlySkill({ slug: 'alpha', name: 'ns/alpha' }, ['*/alpha'])).toBe(true);
  });

  it('未命中返回 false；空名单恒 false', () => {
    expect(isManualOnlySkill({ slug: 'alpha' }, ['beta'])).toBe(false);
    expect(isManualOnlySkill({ slug: 'alpha' }, [])).toBe(false);
  });
});

describe('applyManualSkillPatterns', () => {
  it('命中项标记 hide，未命中项保持原对象', () => {
    const skills: AgentPrepSkill[] = [
      { slug: 'alpha', content: 'a', description: 'alpha' },
      { slug: 'beta', content: 'b', description: 'beta' },
    ];
    const applied = applyManualSkillPatterns(skills, ['alpha']);
    expect(applied[0]?.hide).toBe(true);
    expect(applied[1]).toBe(skills[1]);
    expect(skills[0]?.hide).toBeUndefined();
  });

  it('无模式时返回原数组（不产生拷贝）', () => {
    const skills = [{ slug: 'alpha', content: 'a' }];
    expect(applyManualSkillPatterns(skills, [])).toBe(skills);
  });

  it('技能索引描述按词边界截断，不截半个英文词', () => {
    const description = 'word '.repeat(30).trim();
    const block = renderSkillsIndexBlock(
      [{ slug: 'alpha', content: 'a', description }],
      { descriptionCap: 80 },
    );
    const line = block?.split('\n').find((item) => item.startsWith('- alpha')) ?? '';
    const capped = line.slice(line.indexOf(': ') + 2);
    const cut = capped.slice(0, -1);
    expect(capped.endsWith('…')).toBe(true);
    expect(description.startsWith(cut)).toBe(true);
    expect(description.charAt(cut.length)).toBe(' ');
  });

  it('命中项从模型技能索引过滤，未命中项保留', () => {
    const applied = applyManualSkillPatterns(
      [
        { slug: 'alpha', content: 'a', description: 'alpha 描述' },
        { slug: 'beta', content: 'b', description: 'beta 描述' },
      ],
      ['alpha'],
    );
    const block = renderSkillsIndexBlock(applied);
    expect(block).not.toContain('- alpha');
    expect(block).toContain('- beta');
  });
});
