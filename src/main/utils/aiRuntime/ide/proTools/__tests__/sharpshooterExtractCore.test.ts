/**
 * Sharpshooter 抽取测试：四类规则识别、标签置信度、去重键、噪声过滤与输出上限。
 */

import {
  buildSharpshooterDedupeKey,
  extractSharpshooterMemories,
} from '../sharpshooterExtractCore';

/** 四类混合样本 */
const MIXED_SAMPLE = [
  '- 我更喜欢使用 pnpm 而不是 npm',
  '我们决定采用 Zustand 作为状态管理',
  '提交前必须运行 lint',
  '项目使用 Electron 构建桌面应用',
].join('\n');

describe('sharpshooterExtractCore 四类规则抽取', () => {
  it('识别偏好、决策、约束、事实', () => {
    const result = extractSharpshooterMemories(MIXED_SAMPLE, { now: 1000 });
    expect(result.candidates.map((item) => item.kind)).toEqual([
      'preference',
      'decision',
      'constraint',
      'fact',
    ]);
    expect(result.candidates.every((item) => item.createdAt === 1000)).toBe(true);
    expect(result.candidates.every((item) => item.source === 'user')).toBe(true);
    expect(result.candidates.every((item) => item.dedupeKey.startsWith(item.kind))).toBe(true);
    expect(new Set(result.candidates.map((item) => item.id)).size).toBe(4);
  });

  it('按类别给出不同置信度与标签', () => {
    const result = extractSharpshooterMemories(MIXED_SAMPLE, { now: 1000 });
    const [preference, decision, constraint, fact] = result.candidates;
    expect(constraint.confidence).toBeGreaterThan(decision.confidence);
    expect(decision.confidence).toBeGreaterThan(preference.confidence);
    expect(preference.confidence).toBeGreaterThan(fact.confidence);
    expect(preference.tags).toContain('preference');
    expect(decision.tags).toContain('choice');
    expect(constraint.tags).toContain('mandatory');
    expect(fact.tags).toContain('context');
  });

  it('相同语句只保留一条候选', () => {
    const text = ['提交前必须运行 lint', '提交前必须运行 lint'].join('\n');
    const result = extractSharpshooterMemories(text, { now: 1 });
    expect(result.candidates).toHaveLength(1);
    expect(result.dropped).toBe(1);
    expect(result.truncated).toBe(false);
  });

  it('输出按类别与去重键确定性排序', () => {
    const first = extractSharpshooterMemories(MIXED_SAMPLE, { now: 5 });
    const second = extractSharpshooterMemories(MIXED_SAMPLE, { now: 5 });
    expect(first).toEqual(second);
    expect(first.candidates.map((item) => item.kind)).toEqual([
      'preference',
      'decision',
      'constraint',
      'fact',
    ]);
  });
});

describe('sharpshooterExtractCore 去重键与输出约束', () => {
  it('去重键忽略大小写、空白与标点', () => {
    const left = buildSharpshooterDedupeKey('fact', '项目使用   PNPM，安装依赖');
    const right = buildSharpshooterDedupeKey('fact', '项目使用 pnpm 安装依赖');
    expect(left).toBe(right);
    expect(left.startsWith('fact:')).toBe(true);
  });

  it('超过候选上限时截断并记录丢弃数', () => {
    const lines = Array.from({ length: 10 }, (_, index) => `规则 ${index} 必须保持唯一`);
    const result = extractSharpshooterMemories(lines.join('\n'), { maxCandidates: 3, now: 1 });
    expect(result.candidates).toHaveLength(3);
    expect(result.truncated).toBe(true);
    expect(result.dropped).toBe(7);
    expect(result.candidates.every((item) => item.kind === 'constraint')).toBe(true);
  });

  it('跳过代码围栏、短行、表格与链接', () => {
    const text = [
      '```',
      '必须忽略代码块',
      '```',
      '必须运行 lint',
      'ok',
      '| --- | --- |',
      'https://example.com 必须忽略链接',
    ].join('\n');
    const result = extractSharpshooterMemories(text, { now: 1 });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].text).toBe('必须运行 lint');
  });

  it('正文按配置长度截断', () => {
    const longText = `必须${'长'.repeat(200)}`;
    const result = extractSharpshooterMemories(longText, { now: 1, maxTextLength: 40 });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].text.length).toBe(40);
  });

  it('最低置信度可过滤低权重事实', () => {
    const result = extractSharpshooterMemories('项目使用 Electron 构建桌面应用', {
      now: 1,
      minConfidence: 0.7,
    });
    expect(result.candidates).toHaveLength(0);
  });

  it('空文本不产生候选', () => {
    const result = extractSharpshooterMemories('   \n\n', { now: 1 });
    expect(result.candidates).toHaveLength(0);
    expect(result.dropped).toBe(0);
  });
});
