// info permissionMode 三档免审批单测：auto 全放行（forceApproval 除外）/ explore 仅 readOnly 放行 / ask 维持原判定
// info refactor-edge-agent-shared-base Task 2
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { createNeedsApproval } from '../toolAdapter';
import {
  clearAllSessionApprovals,
  markApprovalForSession,
} from '../tools/approvalSessionMemory';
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

// info approve-for-session 数据面：会话范围记忆命中后 needsApproval 自动放行
describe('createNeedsApproval 会话范围审批记忆', () => {
  beforeEach(() => {
    clearAllSessionApprovals();
  });

  afterEach(() => {
    clearAllSessionApprovals();
  });

  it('记忆命中（工具+参数模式）→ 免审批放行', async () => {
    markApprovalForSession('conv-sm1', 'page_click', { selector: '#ok' });
    const needs = createNeedsApproval(makeTool(), 'conv-sm1');
    expect(await needs({ selector: '#ok' }, {})).toBe(false);
  });

  it('同工具异参数不命中 → 维持需审批', async () => {
    markApprovalForSession('conv-sm2', 'page_click', { selector: '#ok' });
    const needs = createNeedsApproval(makeTool(), 'conv-sm2');
    expect(await needs({ selector: '#cancel' }, {})).toBe(true);
  });

  it('needsApprovalInput 工具同样受会话记忆放行', async () => {
    markApprovalForSession('conv-sm3', 'agent_step', { action: 'deploy' });
    const needs = createNeedsApproval(
      makeTool({ name: 'agent_step', needsApprovalInput: () => true }),
      'conv-sm3',
    );
    expect(await needs({ action: 'deploy' }, {})).toBe(false);
    expect(await needs({ action: 'rollback' }, {})).toBe(true);
  });

  it('跨会话不命中 → 维持需审批', async () => {
    markApprovalForSession('conv-sm4', 'page_click', { selector: '#ok' });
    const needs = createNeedsApproval(makeTool(), 'conv-other');
    expect(await needs({ selector: '#ok' }, {})).toBe(true);
  });
});
