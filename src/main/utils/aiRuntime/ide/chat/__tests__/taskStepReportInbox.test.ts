/**
 * taskStepReportInbox 单测。
 *
 * 覆盖：按线程隔离、取出即清空、上限裁剪与显式清空。
 */

import {
  TASK_STEP_REPORT_INBOX_LIMIT,
  clearThreadStepReports,
  enqueueThreadStepReport,
  takeThreadStepReports,
} from '../taskStepReportInbox';

describe('taskStepReportInbox', () => {
  it('按线程隔离且原子取出后清空', () => {
    enqueueThreadStepReport('t1', '步骤 1 完成');
    enqueueThreadStepReport('t2', '步骤 2 完成');
    expect(takeThreadStepReports('t1')).toEqual(['步骤 1 完成']);
    expect(takeThreadStepReports('t1')).toEqual([]);
    expect(takeThreadStepReports('t2')).toEqual(['步骤 2 完成']);
  });

  it('忽略空线程与空正文', () => {
    enqueueThreadStepReport('', '无主报告');
    enqueueThreadStepReport('t1', '   ');
    expect(takeThreadStepReports('t1')).toEqual([]);
  });

  it('超过上限时保留最新报告', () => {
    for (let index = 0; index < TASK_STEP_REPORT_INBOX_LIMIT + 3; index += 1) {
      enqueueThreadStepReport('t1', `报告-${index}`);
    }
    const reports = takeThreadStepReports('t1');
    expect(reports).toHaveLength(TASK_STEP_REPORT_INBOX_LIMIT);
    expect(reports[0]).toBe('报告-3');
    expect(reports[reports.length - 1]).toBe(
      `报告-${TASK_STEP_REPORT_INBOX_LIMIT + 2}`,
    );
  });

  it('清空后不再注入旧报告', () => {
    enqueueThreadStepReport('t1', '旧报告');
    clearThreadStepReports('t1');
    expect(takeThreadStepReports('t1')).toEqual([]);
  });
});
