// info permissionMode 三档免审批单测：auto 全放行（forceApproval 除外）/ explore 仅 readOnly 放行 / ask 维持原判定
// info refactor-edge-agent-shared-base Task 2
import { createNeedsApproval } from '../toolAdapter';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';

// info 构造最小工具定义
function makeTool(over: Partial<AnyAgentTool> = {}): AnyAgentTool {
  return {
    name: 'page_click',
    description: 'd',
    parameters: {},
    execute: async () => ({}),
    ...over,
  };
}

describe('createNeedsApproval permissionMode 三档', () => {
  it('auto：非 forceApproval 工具免审批（无策略快照 fail-closed 场景也放行）', async () => {
    const needs = createNeedsApproval(makeTool(), 'c1', undefined, 'auto');
    expect(await needs({}, {})).toBe(false);
  });

  it('auto：forceApproval 工具不被覆盖，仍需审批', async () => {
    const needs = createNeedsApproval(
      makeTool({ name: 'ask_user', forceApproval: true }),
      'c1',
      undefined,
      'auto',
    );
    expect(await needs({}, {})).toBe(true);
  });

  it('auto：needsApprovalInput 优先级不受影响（危险 action 仍审批）', async () => {
    const needs = createNeedsApproval(
      makeTool({
        name: 'agent_step',
        needsApprovalInput: () => true,
      }),
      'c1',
      undefined,
      'auto',
    );
    expect(await needs({}, {})).toBe(true);
  });

  it('explore：readOnly 工具放行', async () => {
    const needs = createNeedsApproval(
      makeTool({ name: 'page_read_page', readOnly: true }),
      'c1',
      undefined,
      'explore',
    );
    expect(await needs({}, {})).toBe(false);
  });

  it('explore：写操作工具维持原判定（fail-closed 需审批）', async () => {
    const needs = createNeedsApproval(makeTool(), 'c1', undefined, 'explore');
    expect(await needs({}, {})).toBe(true);
  });

  it('ask/未设置：维持原判定（fail-closed 需审批，行为不变）', async () => {
    const needsAsk = createNeedsApproval(makeTool(), 'c1', undefined, 'ask');
    expect(await needsAsk({}, {})).toBe(true);
    const needsUnset = createNeedsApproval(makeTool(), 'c1');
    expect(await needsUnset({}, {})).toBe(true);
  });
});
