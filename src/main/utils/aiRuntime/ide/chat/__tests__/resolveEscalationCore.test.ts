// info resolveEscalationCore 单测：pending 预览强制 resolve 的决策与上限

import { createSoftToolEscalationState } from '../providerStopRecoveryCore';
import { decidePendingResolveToolChoice } from '../resolveEscalationCore';

describe('decidePendingResolveToolChoice', () => {
  it('无 pending 时不强制', () => {
    const state = createSoftToolEscalationState();
    expect(
      decidePendingResolveToolChoice({
        requirementId: null,
        lastToolCalls: [],
        escalation: state,
        supportsForcedToolChoice: true,
      }),
    ).toEqual({ clearRequirement: false });
  });

  it('pending 且上一步未 resolve/reject → 强制 resolve', () => {
    const state = createSoftToolEscalationState();
    expect(
      decidePendingResolveToolChoice({
        requirementId: 'r1',
        lastToolCalls: [{ toolName: 'ast_edit' }],
        escalation: state,
        supportsForcedToolChoice: true,
      }),
    ).toEqual({ forceToolName: 'resolve', clearRequirement: false });
  });

  it('上一步已 resolve/reject → 满足并清理', () => {
    const state = createSoftToolEscalationState();
    // info 先制造一次未满足以确认随后满足会复位
    decidePendingResolveToolChoice({
      requirementId: 'r1',
      lastToolCalls: [],
      escalation: state,
      supportsForcedToolChoice: true,
    });
    const decision = decidePendingResolveToolChoice({
      requirementId: 'r1',
      lastToolCalls: [{ toolName: 'reject' }],
      escalation: state,
      supportsForcedToolChoice: true,
    });
    expect(decision).toEqual({ clearRequirement: false });
    expect(state.escalations).toBe(0);
  });

  it('连续未满足达上限 → 放弃并清理', () => {
    const state = createSoftToolEscalationState();
    let last = decidePendingResolveToolChoice({
      requirementId: 'r1',
      lastToolCalls: [],
      escalation: state,
      supportsForcedToolChoice: true,
    });
    for (let i = 0; i < 5 && !last.clearRequirement; i += 1) {
      last = decidePendingResolveToolChoice({
        requirementId: 'r1',
        lastToolCalls: [],
        escalation: state,
        supportsForcedToolChoice: true,
      });
    }
    expect(last.clearRequirement).toBe(true);
  });

  it('provider 不支持强制工具选择时不强制', () => {
    const state = createSoftToolEscalationState();
    expect(
      decidePendingResolveToolChoice({
        requirementId: 'r1',
        lastToolCalls: [],
        escalation: state,
        supportsForcedToolChoice: false,
      }),
    ).toEqual({ clearRequirement: false });
  });
});
