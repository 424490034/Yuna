/**
 * systemPromptGovernanceCore 单测
 * 覆盖：技能索引渲染护栏、段落级包含去重、溢出预算分类、usage 背书检测。
 */

import {
  renderSkillsIndexBlock,
  renderSkillsIndexBlockDetailed,
  splitComparablePromptBlocks,
  promptBlocksContain,
  dedupeAlwaysApplyRulesWithSources,
  dedupeAppendedBlocksAgainstBase,
  estimateSystemTokens,
  classifySystemBudget,
  buildContextBudgetNotice,
  isUsageBackedOverflow,
  CONTEXT_BUDGET_WARN_RATIO,
  resolveSystemPromptTokenBudget,
  systemTokenBudgetToBytes,
} from '../chat/systemPromptGovernanceCore';
import type { AgentPrepRule } from '../chat/agentMessagePrepCore';

describe('renderSkillsIndexBlock', () => {
  it('空技能列表返回 null', () => {
    expect(renderSkillsIndexBlock([])).toBeNull();
  });

  it('逐条渲染 slug: description 并含 MUST read skill:// 头指令（S8 契约句逐字等价）', () => {
    const block = renderSkillsIndexBlock([
      { slug: 'demo', content: '正文', description: '演示技能' },
      { slug: 'review', content: '正文' },
    ]);
    // info S8：契约句与蓝本逐字等价
    expect(block).toContain('Matching skill → MUST read `skill://<name>` first.');
    expect(block).toContain('【可用技能】');
    expect(block).toContain('skill://');
    expect(block).not.toContain('read_file');
    expect(block).toContain('- demo: 演示技能');
    expect(block).toContain('- review');
  });

  it('description 折叠为单行', () => {
    const block = renderSkillsIndexBlock([
      { slug: 'a', content: 'x', description: '多行\n描述\t文本' },
    ]);
    expect(block).toContain('- a: 多行 描述 文本');
  });

  it('hide 条目不进索引；全 hide 返回 null', () => {
    const block = renderSkillsIndexBlock([
      { slug: 'visible', content: 'x' },
      { slug: 'hidden', content: 'x', hide: true },
    ]);
    expect(block).toContain('- visible');
    expect(block).not.toContain('- hidden');
    expect(renderSkillsIndexBlock([{ slug: 'only-hidden', content: 'x', hide: true }])).toBeNull();
  });

  it('缺省不限制条目：超过 100 条全量渲染且无省略提示', () => {
    const skills = Array.from({ length: 150 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
    }));
    const block = renderSkillsIndexBlock(skills) as string;
    // info 缺省不限制条目：技能清单全量进入索引，尾部技能不得被静默丢弃
    expect(block).toContain('- s149');
    expect(block).not.toContain('条技能省略');
  });

  it('显式传 maxItems 时按护栏截断并附省略提示', () => {
    const skills = Array.from({ length: 25 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
    }));
    const block = renderSkillsIndexBlock(skills, { maxItems: 20 }) as string;
    expect(block).toContain('其余 5 条技能省略');
  });

  it('显式传 budgetBytes 时按字节护栏截断并附省略提示', () => {
    const skills = Array.from({ length: 100 }, () => ({
      slug: 'x'.repeat(60),
      content: 'x',
    }));
    const block = renderSkillsIndexBlock(skills, { budgetBytes: 1024 }) as string;
    expect(block).toContain('条技能省略');
    expect(Buffer.byteLength(block, 'utf8')).toBeLessThan(1024 + 200);
  });
});

describe('renderSkillsIndexBlockDetailed（W3 溢出补发明细）', () => {
  it('无溢出时 omittedSkills 为空且 block 与兼容版逐字节一致', () => {
    const skills = Array.from({ length: 20 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
      description: `技能 ${i}`,
    }));
    const detailed = renderSkillsIndexBlockDetailed(skills);
    expect(detailed.omittedSkills).toHaveLength(0);
    expect(detailed.block).toBe(renderSkillsIndexBlock(skills));
    expect(detailed.block).not.toContain('条技能省略');
  });

  it('缺省不限制：150 条全量渲染且 omittedSkills 为空', () => {
    const skills = Array.from({ length: 150 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
    }));
    const detailed = renderSkillsIndexBlockDetailed(skills);
    expect(detailed.omittedSkills).toHaveLength(0);
    expect(detailed.block).toContain('- s149');
    expect(detailed.block).not.toContain('条技能省略');
  });

  it('显式 maxItems 时 omittedSkills 精确等于被截断尾部（保序）且省略计数一致', () => {
    const skills = Array.from({ length: 25 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
    }));
    const detailed = renderSkillsIndexBlockDetailed(skills, { maxItems: 20 });
    expect(detailed.omittedSkills.map((s) => s.slug)).toEqual([
      's20',
      's21',
      's22',
      's23',
      's24',
    ]);
    expect(detailed.block).toContain(`其余 ${detailed.omittedSkills.length} 条技能省略`);
  });

  it('显式 budgetBytes 时省略计数与 omittedSkills 长度严格一致', () => {
    const skills = Array.from({ length: 100 }, () => ({
      slug: 'x'.repeat(60),
      content: 'x',
    }));
    const detailed = renderSkillsIndexBlockDetailed(skills, { budgetBytes: 1024 });
    expect(detailed.omittedSkills.length).toBeGreaterThan(0);
    expect(detailed.block).toContain(`其余 ${detailed.omittedSkills.length} 条技能省略`);
  });

  it('hide 条目既不进索引也不进 omittedSkills；空清单返回 null 与空清单', () => {
    const detailed = renderSkillsIndexBlockDetailed([
      { slug: 'a', content: 'x' },
      { slug: 'hidden', content: 'x', hide: true },
    ]);
    expect(detailed.omittedSkills.map((s) => s.slug)).toEqual([]);
    expect(detailed.block).toContain('- a');
    expect(detailed.block).not.toContain('- hidden');
    const empty = renderSkillsIndexBlockDetailed([{ slug: 'h', content: 'x', hide: true }]);
    expect(empty.block).toBeNull();
    expect(empty.omittedSkills).toEqual([]);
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

// ─── GAP-5 装配层窗口预算（预防超限死路） ───
describe('resolveSystemPromptTokenBudget（窗口派生 system 预算）', () => {
  it('窗口缺省/非正数返回 undefined（调用方回退固定预算）', () => {
    expect(resolveSystemPromptTokenBudget(undefined)).toBeUndefined();
    expect(resolveSystemPromptTokenBudget(0)).toBeUndefined();
    expect(resolveSystemPromptTokenBudget(-1)).toBeUndefined();
  });

  it('窗口已知返回正数预算（死路不可达的前缀安全上限 × system 份额）', () => {
    const budget = resolveSystemPromptTokenBudget(200_000);
    expect(budget).toBeDefined();
    expect(budget!).toBeGreaterThan(0);
    // system 份额 ≤ 前缀安全上限（0.7），预算不应超过窗口本身
    expect(budget!).toBeLessThan(200_000);
  });

  it('预算恒满足死路不可达条件（system 段 ≤ 前缀安全上限，份额 0.7 < 1）', () => {
    // 对若干窗口验证：0.7×prefixSafe ≤ prefixSafe = limit − min(20000,0.4limit) − 1000
    for (const window of [16_000, 32_000, 128_000, 200_000]) {
      const budget = resolveSystemPromptTokenBudget(window);
      expect(budget!).toBeGreaterThanOrEqual(0);
      // 预算 = floor(prefixSafe × 0.7) ≤ prefixSafe（数学上 0.7 < 1 保证）
      // prefixSafe = limit − min(20000, 0.4limit) − 1000 ≥ 0 时预算非负
      expect(budget!).toBeLessThanOrEqual(window);
    }
  });

  it('小窗口预算随窗口收紧（预防小窗死路）', () => {
    const small = resolveSystemPromptTokenBudget(16_000)!;
    const large = resolveSystemPromptTokenBudget(200_000)!;
    expect(small).toBeLessThan(large);
  });

  it('systemTokenBudgetToBytes 为 token 预算 ×3（estimateSystemTokens 逆）', () => {
    expect(systemTokenBudgetToBytes(1000)).toBe(3000);
    // 与 estimateSystemTokens 同口径：bytes/3 上取整 ≈ tokens
    expect(estimateSystemTokens(systemTokenBudgetToBytes(1000))).toBe(1000);
  });
});
