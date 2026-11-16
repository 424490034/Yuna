/**
 * taskStepReportCore 单测。
 *
 * 覆盖：进度报告文案、失败报告文案、空交付物占位与同步骤去重。
 */

import {
  buildTaskStepFailureReport,
  buildTaskStepProgressReport,
  claimTaskStepReport,
} from '../taskStepReportCore';

describe('buildTaskStepProgressReport', () => {
  it('包含步骤位置、交付物与系统进度语义', () => {
    const report = buildTaskStepProgressReport({
      stepId: 'a',
      index: 0,
      total: 4,
      deliverable: '整理完成：src/app.ts',
    });
    expect(report.kind).toBe('progress');
    expect(report.stepId).toBe('a');
    expect(report.text).toContain('kind="progress"');
    expect(report.text).toContain('step-id="a"');
    expect(report.text).toContain('步骤 1/4 已完成');
    expect(report.text).toContain('整理完成：src/app.ts');
    expect(report.text).toContain('不是新的用户请求');
  });

  it('空交付物使用明确占位而不是静默丢失', () => {
    const report = buildTaskStepProgressReport({ stepId: 'b', index: 1, total: 4 });
    expect(report.text).toContain('未返回文本交付物');
  });
});

describe('buildTaskStepFailureReport', () => {
  it('包含失败原因与失败语义，不伪造成功报告', () => {
    const report = buildTaskStepFailureReport({
      stepId: 'a',
      index: 0,
      total: 4,
      reason: '子任务失败',
    });
    expect(report.kind).toBe('failure');
    expect(report.text).toContain('kind="failure"');
    expect(report.text).toContain('失败或受阻：子任务失败');
    expect(report.text).toContain('没有可用交付物');
    expect(report.text).not.toContain('已完成。以下为该步交付物');
  });

  it('空原因回退为未完成说明', () => {
    const report = buildTaskStepFailureReport({ stepId: 'a', index: 0, total: 1, reason: '  ' });
    expect(report.text).toContain('步骤未完成');
  });
});

describe('claimTaskStepReport', () => {
  it('同一步骤只允许投递一次', () => {
    const sent = new Set<string>();
    expect(claimTaskStepReport(sent, 'a')).toBe(true);
    expect(claimTaskStepReport(sent, 'a')).toBe(false);
    expect(claimTaskStepReport(sent, 'b')).toBe(true);
  });
});
