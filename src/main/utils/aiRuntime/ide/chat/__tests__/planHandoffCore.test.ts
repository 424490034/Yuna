/**
 * planHandoffCore 测试 — 子代理计划 handoff 摘要块构建。
 */
import path from 'node:path';
import {
  buildPlanHandoffBlock,
  PLAN_HANDOFF_EXCERPT_MAX_CHARS,
  resolvePlanHandoffSummary,
} from '../planHandoffCore';

describe('resolvePlanHandoffSummary 计划摘要解析', () => {
  it('无正文返回 undefined（无计划不注入）', () => {
    expect(
      resolvePlanHandoffSummary({ workspaceRoot: path.resolve('/ws'), markdown: '   ' }),
    ).toBeUndefined();
  });

  it('标题缺省回落「执行计划」', () => {
    const summary = resolvePlanHandoffSummary({
      workspaceRoot: path.resolve('/ws'),
      markdown: '# 计划',
    });
    expect(summary?.title).toBe('执行计划');
  });

  it('计划文件在工作区内时计算相对路径（正斜杠形态）', () => {
    const summary = resolvePlanHandoffSummary({
      workspaceRoot: path.resolve('/ws'),
      markdown: '# 计划',
      absPath: path.resolve('/ws/.yuna/plans/approved.md'),
    });
    expect(summary?.relPath).toBe('.yuna/plans/approved.md');
  });

  it('计划文件在工作区外时仅保留绝对路径', () => {
    const absPath = path.resolve('/elsewhere/plan.md');
    const summary = resolvePlanHandoffSummary({
      workspaceRoot: path.resolve('/ws'),
      markdown: '# 计划',
      absPath,
    });
    expect(summary?.relPath).toBeUndefined();
    expect(summary?.absPath).toBe(absPath);
  });
});

describe('buildPlanHandoffBlock 计划 handoff 注入块', () => {
  it('undefined 输入返回空串（子代理零变化）', () => {
    expect(buildPlanHandoffBlock(undefined)).toBe('');
  });

  it('块内包含标题/路径/只读约束与冲突规则', () => {
    const block = buildPlanHandoffBlock({
      title: '重构计划',
      relPath: '.yuna/plans/a.md',
      markdown: '# 重构计划\n步骤一',
    });
    expect(block).toContain('【活动计划');
    expect(block).toContain('重构计划');
    expect(block).toContain('.yuna/plans/a.md');
    expect(block).toContain('只读');
    expect(block).toContain('# 重构计划\n步骤一');
  });

  it('无落盘路径时不输出路径行', () => {
    const block = buildPlanHandoffBlock({ title: 't', markdown: '正文' });
    expect(block).not.toContain('- 计划文件：');
  });

  it('正文超上限时截断并标注', () => {
    const markdown = 'x'.repeat(PLAN_HANDOFF_EXCERPT_MAX_CHARS + 100);
    const block = buildPlanHandoffBlock({ title: 't', markdown });
    expect(block).toContain('截断');
    expect(block).not.toContain('x'.repeat(PLAN_HANDOFF_EXCERPT_MAX_CHARS + 100));
    expect(block.length).toBeLessThan(PLAN_HANDOFF_EXCERPT_MAX_CHARS + 500);
  });
});
