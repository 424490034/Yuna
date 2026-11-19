/**
 * planApprovalCore 测试：批准记录反向重放与执行参考门禁。
 */

import {
  appendPlanApprovalRecord,
  isPlanApprovedForExecution,
  normalizePlanApprovalRecords,
  planApprovalPathKey,
  PLAN_APPROVAL_MAX_RECORDS,
  resolveApprovedPlanReference,
  type PlanApprovalRecord,
} from '../planApprovalCore';

/** 批准记录构造 */
function approve(path: string, title?: string): PlanApprovalRecord {
  return {
    mode: 'none',
    approvedPlanFilePath: path,
    ...(title ? { approvedPlanTitle: title } : {}),
  };
}

describe('planApprovalCore 反向重放', () => {
  it('取最近一次批准路径', () => {
    const records: PlanApprovalRecord[] = [approve('a.plan.md'), approve('b.plan.md')];
    expect(resolveApprovedPlanReference(records)).toEqual({
      path: 'b.plan.md',
      title: null,
    });
  });

  it('后续进入 plan 模式使旧批准失效（反向扫描遇 plan 即停）', () => {
    const records: PlanApprovalRecord[] = [approve('a.plan.md'), { mode: 'plan' }];
    expect(resolveApprovedPlanReference(records)).toBeNull();
  });

  it('计划暂停使旧批准失效', () => {
    const records: PlanApprovalRecord[] = [approve('a.plan.md'), { mode: 'plan_paused' }];
    expect(resolveApprovedPlanReference(records)).toBeNull();
  });

  it('批准后再次批准仍取最新路径', () => {
    const records: PlanApprovalRecord[] = [
      { mode: 'plan' },
      approve('a.plan.md'),
      { mode: 'plan' },
      approve('b.plan.md'),
    ];
    expect(resolveApprovedPlanReference(records)?.path).toBe('b.plan.md');
  });

  it('连续相同记录去重，容量上限保留最新', () => {
    const once = appendPlanApprovalRecord([], { mode: 'plan' });
    expect(appendPlanApprovalRecord(once, { mode: 'plan' })).toBe(once);
    let records: PlanApprovalRecord[] = [];
    for (let index = 0; index < PLAN_APPROVAL_MAX_RECORDS + 5; index += 1) {
      records = appendPlanApprovalRecord(records, approve(`p-${index}.md`));
    }
    expect(records).toHaveLength(PLAN_APPROVAL_MAX_RECORDS);
    expect(resolveApprovedPlanReference(records)?.path).toBe(
      `p-${PLAN_APPROVAL_MAX_RECORDS + 4}.md`,
    );
  });
});

describe('planApprovalCore 执行参考门禁', () => {
  it('路径键归一大小写与斜杠后匹配', () => {
    expect(planApprovalPathKey('C:\\WS\\.plans\\A_PLAN.md')).toBe(
      'c:/ws/.plans/a_plan.md',
    );
    const reference = resolveApprovedPlanReference([approve('C:/WS/.plans/A_PLAN.md')]);
    expect(
      isPlanApprovedForExecution(reference, { path: 'c:\\ws\\.plans\\a_plan.md' }),
    ).toBe(true);
  });

  it('未记录路径或路径不同则不注入', () => {
    expect(isPlanApprovedForExecution(null, { path: 'a.plan.md' })).toBe(false);
    const reference = resolveApprovedPlanReference([approve('a.plan.md')]);
    expect(isPlanApprovedForExecution(reference, { path: 'b.plan.md' })).toBe(false);
  });

  it('路径绑定的批准不能放行无路径载荷', () => {
    const reference = resolveApprovedPlanReference([approve('a.plan.md', 'A')]);
    expect(isPlanApprovedForExecution(reference, { title: 'A' })).toBe(false);
  });

  it('无路径批准按标题匹配', () => {
    const reference = resolveApprovedPlanReference([
      { mode: 'none', approvedPlanTitle: '内联计划' },
    ]);
    expect(isPlanApprovedForExecution(reference, { title: ' 内联计划 ' })).toBe(true);
    expect(isPlanApprovedForExecution(reference, { title: '其他' })).toBe(false);
  });

  it('读盘归一丢弃非法记录', () => {
    expect(
      normalizePlanApprovalRecords([
        { mode: 'none', approvedPlanFilePath: ' a.plan.md ' },
        { mode: 'unknown' },
        { mode: 'plan' },
        null,
        'x',
      ]),
    ).toEqual([
      { mode: 'none', approvedPlanFilePath: 'a.plan.md' },
      { mode: 'plan' },
    ]);
  });
});
