/**
 * systemPromptGovernanceCore 单测
 * 覆盖：技能索引渲染护栏、段落级包含去重、溢出预算分类、usage 背书检测。
 */

import {
  renderSkillsIndexBlock,
  SKILLS_INDEX_BUDGET_BYTES,
  SKILLS_INDEX_MAX_ITEMS,
  splitComparablePromptBlocks,
  promptBlocksContain,
  dedupeAlwaysApplyRulesWithSources,
  dedupeAppendedBlocksAgainstBase,
  estimateSystemTokens,
  classifySystemBudget,
  buildContextBudgetNotice,
  isUsageBackedOverflow,
  CONTEXT_BUDGET_WARN_RATIO,
} from '../chat/systemPromptGovernanceCore';
import type { AgentPrepRule } from '../chat/agentMessagePrepCore';

describe('renderSkillsIndexBlock', () => {
  it('空技能列表返回 null', () => {
    expect(renderSkillsIndexBlock([])).toBeNull();
  });

  it('逐条渲染 slug: description 并含 MUST read_file 头指令', () => {
    const block = renderSkillsIndexBlock([
      { slug: 'demo', content: '正文', description: '演示技能' },
      { slug: 'review', content: '正文' },
    ]);
    expect(block).toContain('【可用技能】');
    expect(block).toContain('read_file');
    expect(block).toContain('- demo: 演示技能');
    expect(block).toContain('- review');
  });

  it('description 折叠为单行', () => {
    const block = renderSkillsIndexBlock([
      { slug: 'a', content: 'x', description: '多行\n描述\t文本' },
    ]);
    expect(block).toContain('- a: 多行 描述 文本');
  });

  it('有 skillDir 的条目携带目录路径（工作区外技能可寻址）', () => {
    const block = renderSkillsIndexBlock([
      { slug: 'plugin-skill', content: 'x', skillDir: 'D:/cache/yuna-plugins/frontend-design' },
      { slug: 'builtin', content: 'x' },
    ]);
    // info 工作区外技能（插件/设置域）模型无法 glob 定位，索引必须给出可读路径
    expect(block).toContain('- plugin-skill（目录: D:/cache/yuna-plugins/frontend-design）');
    expect(block).toContain('- builtin');
    expect(block).not.toContain('目录: null');
  });

  it('条目数超上限截断并附省略提示', () => {
    const skills = Array.from({ length: SKILLS_INDEX_MAX_ITEMS + 5 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
    }));
    const block = renderSkillsIndexBlock(skills) as string;
    expect(block).toContain('其余 5 条技能省略');
  });

  it('索引字节超预算截断并附省略提示', () => {
    const skills = Array.from({ length: 100 }, () => ({
      slug: 'x'.repeat(60),
      content: 'x',
    }));
    const block = renderSkillsIndexBlock(skills) as string;
    expect(Buffer.byteLength(block, 'utf8')).toBeLessThan(SKILLS_INDEX_BUDGET_BYTES + 200);
    expect(block).toContain('条技能省略');
  });
});

describe('段落级包含去重', () => {
  it('splitComparablePromptBlocks 按空行分段并规范化空白', () => {
    // info 段内保留换行（按行规范化后以 \n 连接），空白折叠作用于行内
    expect(splitComparablePromptBlocks('a  b\n\nc\n d')).toEqual(['a b', 'c\nd']);
    expect(splitComparablePromptBlocks('')).toEqual([]);
    expect(splitComparablePromptBlocks(null)).toEqual([]);
    expect(splitComparablePromptBlocks(undefined)).toEqual([]);
  });

  it('围栏代码块内空行不分段', () => {
    expect(splitComparablePromptBlocks('```\na\n\nb\n```')).toHaveLength(1);
    expect(splitComparablePromptBlocks('~~~\na\n\nb\n~~~')).toHaveLength(1);
  });

  it('promptBlocksContain 连续子序列精确包含', () => {
    const src = splitComparablePromptBlocks('x\n\np1\n\np2\n\ny');
    expect(promptBlocksContain(src, splitComparablePromptBlocks('p1\n\np2'))).toBe(true);
    expect(promptBlocksContain(src, splitComparablePromptBlocks('p2\n\np1'))).toBe(false);
    expect(promptBlocksContain(src, splitComparablePromptBlocks('p1\n\nz'))).toBe(false);
    expect(promptBlocksContain([], splitComparablePromptBlocks('p'))).toBe(false);
    expect(promptBlocksContain(src, [])).toBe(false);
  });

  it('dedupeAlwaysApplyRulesWithSources 剔除被注入源完整包含的规则', () => {
    const rules: AgentPrepRule[] = [
      { relPath: 'a.md', content: '通用规则段落一\n\n通用规则段落二' },
      { relPath: 'b.md', content: '独立规则' },
    ];
    const out = dedupeAlwaysApplyRulesWithSources(rules, [
      '前缀\n\n通用规则段落一\n\n通用规则段落二\n\n后缀',
    ]);
    expect(out.map((r) => r.relPath)).toEqual(['b.md']);
  });

  it('部分重叠与交错排列不误伤', () => {
    const rules: AgentPrepRule[] = [{ relPath: 'a.md', content: '段落一\n\n段落二' }];
    expect(dedupeAlwaysApplyRulesWithSources(rules, ['段落二\n\n段落一'])).toHaveLength(1);
    expect(dedupeAlwaysApplyRulesWithSources(rules, ['段落一'])).toHaveLength(1);
  });

  it('规则列表内先到先得：后序规则被先序规则包含时剔除', () => {
    const rules: AgentPrepRule[] = [
      { relPath: 'full.md', content: '段落一\n\n段落二' },
      { relPath: 'subset.md', content: '段落一\n\n段落二' },
      { relPath: 'other.md', content: '其他' },
    ];
    const out = dedupeAlwaysApplyRulesWithSources(rules, []);
    expect(out.map((r) => r.relPath)).toEqual(['full.md', 'other.md']);
  });
});

describe('溢出前置检测', () => {
  it('estimateSystemTokens 保守估算 bytes/3 向上取整', () => {
    expect(estimateSystemTokens(9000)).toBe(3000);
    expect(estimateSystemTokens(9001)).toBe(3001);
  });

  it('classifySystemBudget 阈值分类', () => {
    expect(classifySystemBudget(Math.floor(32000 * CONTEXT_BUDGET_WARN_RATIO), 32000)).toBe('ok');
    expect(classifySystemBudget(Math.floor(32000 * CONTEXT_BUDGET_WARN_RATIO) + 1, 32000)).toBe('warn');
    expect(classifySystemBudget(32001, 32000)).toBe('over');
    expect(classifySystemBudget(9999, null)).toBe('unknown');
    expect(classifySystemBudget(9999, 0)).toBe('unknown');
  });

  it('buildContextBudgetNotice 输出含窗口语义的告警块', () => {
    expect(buildContextBudgetNotice('warn')).toContain('system-notice');
    expect(buildContextBudgetNotice('over')).toContain('降级');
  });
});

describe('usage 背书溢出检测', () => {
  it('input+cache 超窗口判溢出', () => {
    expect(isUsageBackedOverflow({ input: 30000, cacheRead: 2000, cacheWrite: 1000 }, 32000)).toBe(true);
    expect(isUsageBackedOverflow({ input: 30000 }, 32000)).toBe(false);
    expect(isUsageBackedOverflow({ input: 99999 }, null)).toBe(false);
    expect(isUsageBackedOverflow({ input: 99999 }, 0)).toBe(false);
    expect(isUsageBackedOverflow({ input: 0, cacheRead: 40000, cacheWrite: 0 }, 32000)).toBe(true);
  });
});

describe('dedupeAppendedBlocksAgainstBase 追加块相对基准去重', () => {
  it('剔除与基准重复的段落，保留追加块独有段', () => {
    const result = dedupeAppendedBlocksAgainstBase('block A\n\nblock B', 'block B\n\nblock C');
    expect(result).toContain('block C');
    expect(result).not.toContain('block B');
  });

  it('追加块全部被基准包含时返回空串', () => {
    expect(dedupeAppendedBlocksAgainstBase('block A\n\nblock B', 'block A\n\nblock B')).toBe('');
  });

  it('空白折叠后视为相同段落', () => {
    expect(dedupeAppendedBlocksAgainstBase('alpha   beta', 'alpha beta')).toBe('');
  });
});
