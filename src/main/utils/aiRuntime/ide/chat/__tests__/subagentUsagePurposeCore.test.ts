// info ST1 子代理轮用量用途归因单测

import {
  buildSubagentRoundUsageKey,
  resolveSubagentUsagePurpose,
} from '../subagentUsagePurposeCore';

describe('resolveSubagentUsagePurpose', () => {
  it('普通委派缺省 subagent', () => {
    expect(resolveSubagentUsagePurpose({})).toBe('subagent');
    expect(resolveSubagentUsagePurpose({ usagePurpose: 'subagent' })).toBe('subagent');
  });

  it('步骤图派生任务归因 step', () => {
    expect(resolveSubagentUsagePurpose({ usagePurpose: 'step' })).toBe('step');
  });
});

describe('buildSubagentRoundUsageKey', () => {
  it('用途进入去重键，step 与 subagent 同轮不互相吞并', () => {
    expect(buildSubagentRoundUsageKey('ta-1', 1, 'subagent')).toBe('subagent:ta-1#round-1');
    expect(buildSubagentRoundUsageKey('ta-1', 1, 'step')).toBe('step:ta-1#round-1');
  });
});
