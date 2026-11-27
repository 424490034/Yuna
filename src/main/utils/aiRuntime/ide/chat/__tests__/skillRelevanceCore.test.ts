/**
 * skillRelevanceCore 单测（W3）
 * 覆盖：相关性打分（精确命中/词重叠/CJK 单字/命名空间末段/使用统计/空文本零分）、
 * 稳定排序（同分原序/不改原数组）与溢出补发块渲染。
 */

import type { AgentPrepSkill } from '../agentMessagePrepCore';
import {
  renderSkillsOverflowBlock,
  scoreSkillRelevance,
  sortSkillsByRelevance,
} from '../skillRelevanceCore';

/** 构造测试技能（正文缺省填充，避免样板膨胀） */
function skillOf(partial: Partial<AgentPrepSkill> & { slug: string }): AgentPrepSkill {
  return { content: 'x', ...partial };
}

describe('scoreSkillRelevance 相关性打分', () => {
  it('slug 精确命中（独立词形边界）+ 词重叠得分', () => {
    // info 精确 4 + slug 词重叠 3 = 7（描述为空）
    expect(scoreSkillRelevance(skillOf({ slug: 'code-review' }), '用 ./code-review 审查')).toBe(7);
    // info 大小写不敏感
    expect(scoreSkillRelevance(skillOf({ slug: 'MySkill' }), 'use myskill now')).toBe(7);
  });

  it('连字符 slug 词形原子性：子串不构成词重叠，完整词形命中', () => {
    // info 'deploy-thing' 为单个拉丁词 token，'deploy' 子串不构成词重叠 → 0
    expect(scoreSkillRelevance(skillOf({ slug: 'deploy-thing' }), 'deploy 服务')).toBe(0);
    // info 用户文本包含完整连字符词形时构成精确命中 + 词重叠
    expect(scoreSkillRelevance(skillOf({ slug: 'deploy-thing' }), 'deploy-thing 服务')).toBe(7);
  });

  it('描述词重叠得分（交集数 × descToken）', () => {
    // info 描述「登录页面测试」与用户文本重叠 登/录/页/面 共 4 词 × 2 = 8
    expect(
      scoreSkillRelevance(skillOf({ slug: 'zzz', description: '登录页面测试' }), '帮我修复登录页面的 bug'),
    ).toBe(8);
  });

  it('CJK 单字粒度：slug 中文独立词精确命中 + 单字重叠', () => {
    // info 精确 4 + 单字重叠（翻/译）2 × 3 = 10
    expect(scoreSkillRelevance(skillOf({ slug: '翻译' }), '帮我翻译这段')).toBe(10);
  });

  it('命名空间 slug 取末段参与匹配', () => {
    expect(scoreSkillRelevance(skillOf({ slug: 'ns/my-skill' }), 'do my-skill now')).toBe(7);
    // info 末段无命中则精确项零分（仅词重叠按实际交集计）
    expect(scoreSkillRelevance(skillOf({ slug: 'ns/my-skill' }), 'other task')).toBe(0);
  });

  it('使用统计加分：近 7 日 +1、曾使用 +1（W8 扩展位）', () => {
    const skill = skillOf({ slug: 'zzz' });
    const text = 'hello';
    expect(scoreSkillRelevance(skill, text)).toBe(0);
    expect(scoreSkillRelevance(skill, text, { recent: true })).toBe(1);
    expect(scoreSkillRelevance(skill, text, { uses: 3 })).toBe(1);
    expect(scoreSkillRelevance(skill, text, { recent: true, uses: 3 })).toBe(2);
  });

  it('空用户文本（空/trim 空）全部零分（含 stats）', () => {
    const skill = skillOf({ slug: 'code-review', description: '审查' });
    expect(scoreSkillRelevance(skill, '')).toBe(0);
    expect(scoreSkillRelevance(skill, '   ')).toBe(0);
    expect(scoreSkillRelevance(skill, '', { recent: true, uses: 9 })).toBe(0);
  });
});

describe('sortSkillsByRelevance 稳定排序', () => {
  it('高分在前；同分保持原序；不改原数组', () => {
    const a = skillOf({ slug: 'alpha' });
    const b = skillOf({ slug: 'beta' });
    const c = skillOf({ slug: 'gamma' });
    const original = [a, b, c];
    const sorted = sortSkillsByRelevance(original, 'fix the beta bug');
    // info beta 命中排首位；alpha/gamma 同零分保持原序
    expect(sorted).toEqual([b, a, c]);
    // info 原数组不受影响（返回新数组）
    expect(original).toEqual([a, b, c]);
  });

  it('空用户文本退化为原序副本（新数组）', () => {
    const a = skillOf({ slug: 'alpha' });
    const b = skillOf({ slug: 'beta' });
    const original = [a, b];
    const sorted = sortSkillsByRelevance(original, '   ');
    expect(sorted).toEqual(original);
    expect(sorted).not.toBe(original);
  });

  it('使用统计（statsBySlug）影响排序（W8 扩展位）', () => {
    const a = skillOf({ slug: 'alpha' });
    const b = skillOf({ slug: 'beta' });
    const sorted = sortSkillsByRelevance([a, b], 'hello', new Map([['alpha', { recent: true }]]));
    expect(sorted).toEqual([a, b]);
  });
});

describe('renderSkillsOverflowBlock 溢出补发块', () => {
  it('渲染头部计数 + 条目清单 + 读取指引', () => {
    const block = renderSkillsOverflowBlock([
      skillOf({ slug: 'x1', description: '多行\n描述' }),
      skillOf({ slug: 'x2' }),
    ]);
    expect(block).toContain('【其余可用技能（本轮补充，共 2 条）】');
    expect(block).toContain('<skills>');
    expect(block).toContain('- x1: 多行 描述');
    expect(block).toContain('- x2');
    expect(block).toContain('</skills>');
    expect(block).toContain('按需读取：read skill://<slug>');
    // info 一次性补充语义说明
    expect(block).toContain('一次性补充');
  });

  it('空清单与全隐藏清单返回 null 不注入', () => {
    expect(renderSkillsOverflowBlock([])).toBeNull();
    expect(renderSkillsOverflowBlock([skillOf({ slug: 'hidden', hide: true })])).toBeNull();
  });

  it('隐藏条目被过滤不计数', () => {
    const block = renderSkillsOverflowBlock([
      skillOf({ slug: 'a' }),
      skillOf({ slug: 'hidden', hide: true }),
    ]);
    expect(block).toContain('共 1 条');
    expect(block).not.toContain('- hidden');
  });

  it('外部说明行优先于默认文案', () => {
    const block = renderSkillsOverflowBlock([skillOf({ slug: 'a' })], '自定义补充说明');
    expect(block).toContain('自定义补充说明');
    expect(block).not.toContain('本轮一次性补充，后续轮次不再重复');
  });
});
