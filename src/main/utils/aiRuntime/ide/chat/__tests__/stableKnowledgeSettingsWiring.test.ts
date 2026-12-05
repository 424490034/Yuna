/**
 * @jest-environment node
 */
// info AF5 稳定知识块设置接线测试：ideChatService 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式，同 costGateWiring.test.ts）；
// info 冻结块/桥接语义由 stableKnowledgeBlockCore.test.ts 真实单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('AF5 稳定知识块设置接线（读取链）', () => {
  it('设置读取函数存在且走 agent 域快照', () => {
    expect(chatServiceSource).toContain('function resolveStableKnowledgeSetting()');
    const fnIdx = indexOfOrThrow('function resolveStableKnowledgeSetting()');
    const block = chatServiceSource.slice(fnIdx, fnIdx + 400);
    expect(block).toContain('readAgentSettingsSnapshot().stableKnowledge');
    expect(block).toContain('=== true');
  });

  it('巩固完成桥接装配点传入设置开关（巩固后刷新调度）', () => {
    const bridgeIdx = indexOfOrThrow('installStableKnowledgeConsolidationBridge({');
    const block = chatServiceSource.slice(bridgeIdx, bridgeIdx + 300);
    expect(block).toContain('enabled: resolveStableKnowledgeSetting()');
    expect(block).toContain('workspaceRoot');
  });

  it('系统提示装配点取会话冻结块并传入装配器（enabled 关闭时零注入）', () => {
    const acquireIdx = indexOfOrThrow('acquireSessionStableKnowledgeBlock({');
    const block = chatServiceSource.slice(acquireIdx, acquireIdx + 400);
    expect(block).toContain('enabled: resolveStableKnowledgeSetting()');
    expect(block).toContain('threadId');
  });

  it('冻结块在装配点取会话冻结块并以项目段注入（enabled 关闭时零注入）', () => {
    const pushIdx = indexOfOrThrow('const stableKnowledgeBlock = await stableKnowledgePromise;');
    const block = chatServiceSource.slice(pushIdx, pushIdx + 260);
    expect(block).toContain("pushProject('stableKnowledge', stableKnowledgeBlock)");
  });
});
