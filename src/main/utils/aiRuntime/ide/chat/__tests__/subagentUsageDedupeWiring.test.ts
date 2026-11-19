/**
 * @jest-environment node
 */
// info 子代理/团队轮用量归集接线契约：ideChatService 与团队编排器顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式），去重语义由 usageLedgerCore/costGateCore/usageStatsService 真实单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（子代理轮结算接线数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

// info 团队编排器源码（团队轮用量归集接线数据源）
const teamSource = readFileSync(
  join(__dirname, '..', '..', 'team', 'ideTeamOrchestrator.ts'),
  'utf8',
);

/** 取源码中 anchor 从 from 起首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(source: string, anchor: string, from = 0): number {
  const index = source.indexOf(anchor, from);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('子代理轮用量去重接线', () => {
  it('每轮生成稳定 usageKey（用途 + task id + 轮次），try 与 catch 共用同键', () => {
    expect(chatServiceSource).toContain('resolveSubagentUsagePurpose(task)');
    expect(chatServiceSource).toMatch(
      /const subRoundUsageKey = buildSubagentRoundUsageKey\(task\.id, subRound, subUsagePurpose\);/,
    );
    // info 成功收口与失败补账都携带同键（同一 usage 不重复入账）
    const usageRecords = chatServiceSource.match(/usageKey: subRoundUsageKey,/g) ?? [];
    expect(usageRecords.length).toBeGreaterThanOrEqual(6);
  });

  it('步骤图派生任务标记 step 用途，普通委派保持 subagent', () => {
    expect(chatServiceSource).toContain("stepTask.usagePurpose = 'step';");
    // info 子代理轮入账使用解析后的用途，不再硬编码 subagent
    const purposeRecords = chatServiceSource.match(/purpose: subUsagePurpose,/g) ?? [];
    expect(purposeRecords.length).toBeGreaterThanOrEqual(4);
  });

  it('成功收口：遥测、归因台账与成本闸均携带本轮 usageKey', () => {
    const successStart = indexOfOrThrow(
      chatServiceSource,
      'subTotalUsage = (await subResult.totalUsage) as',
    );
    const successEnd = indexOfOrThrow(
      chatServiceSource,
      'const keepAlive = task.keepAlive === true;',
      successStart,
    );
    const block = chatServiceSource.slice(successStart, successEnd);
    expect(block).toContain('purpose: subUsagePurpose,');
    expect(block).toContain('usageKey: subRoundUsageKey,');
    expect(block).toContain('costGateStore.recordTurn({');
  });

  it('失败/中止补账：catch 路径同样携带本轮 usageKey', () => {
    const catchStart = indexOfOrThrow(
      chatServiceSource,
      '} catch (err) {\n              // info 异常路径清理：停止超时计时器',
    );
    const catchEnd = indexOfOrThrow(
      chatServiceSource,
      '// info 中断语义映射：AbortError/中止信号',
      catchStart,
    );
    const block = chatServiceSource.slice(catchStart, catchEnd);
    expect(block).toContain('costGateStore.recordTurn({');
    expect(block).toContain('usageKey: subRoundUsageKey,');
    expect(block).toContain("action: 'subagent-record-error'");
  });
});

describe('团队轮用量按父会话归集接线', () => {
  it('非流式与流式团队轮用量事件均带 threadId 与 purpose=team', () => {
    const genStart = indexOfOrThrow(teamSource, 'function recordTeamGenerateUsage(input: {');
    const genEnd = indexOfOrThrow(teamSource, ' * lead 规划期用户澄清回路', genStart);
    const genBlock = teamSource.slice(genStart, genEnd);
    expect(genBlock).toContain('threadId: input.threadId,');
    expect(genBlock).toContain("purpose: 'team',");

    const streamStart = indexOfOrThrow(teamSource, '// info 按 step 累加 token 用量并落盘');
    const streamEnd = indexOfOrThrow(teamSource, '// info 专家完成：带 scope 的 done 事件', streamStart);
    const streamBlock = teamSource.slice(streamStart, streamEnd);
    expect(streamBlock).toContain('threadId: ctx.record.threadId,');
    expect(streamBlock).toContain("purpose: 'team',");
    expect(streamBlock).toContain('recordTeamCostGateTurn({');
  });
});
