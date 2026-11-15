/**
 * teamAffinityCore — 团队线程链角色命名空间隔离单测。
 */
import { buildAnthropicThreadKey } from '../../chat/anthropicThreads/anthropicThreadKeyCore';
import {
  teamExpertAffinityRole,
  teamLeadAffinityRole,
  teamPeerAffinityRole,
  teamReviewAffinityRole,
} from '../teamAffinityCore';

/** 线程链公共维度 */
const BASE = {
  sessionAffinityId: 'thread-1',
  providerKey: 'anthropic',
  modelRef: 'claude-sonnet',
};

describe('teamAffinityCore', () => {
  it('团队主链与主轮同 provider/model 时线程键不同', () => {
    const mainKey = buildAnthropicThreadKey(BASE);
    const leadKey = buildAnthropicThreadKey({
      ...BASE,
      role: teamLeadAffinityRole('thread-1'),
    });

    expect(leadKey).toBeDefined();
    expect(leadKey).not.toBe(mainKey);
  });

  it('lead、专家、评审、peer 四类链路互不共享线程键', () => {
    const keys = [
      buildAnthropicThreadKey({ ...BASE, role: 'main' }),
      buildAnthropicThreadKey({ ...BASE, role: teamLeadAffinityRole('thread-1') }),
      buildAnthropicThreadKey({ ...BASE, role: teamExpertAffinityRole('rev1-t1') }),
      buildAnthropicThreadKey({ ...BASE, role: teamReviewAffinityRole('thread-1') }),
      buildAnthropicThreadKey({ ...BASE, role: teamPeerAffinityRole('rev1-t1') }),
    ];

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('同一任务角色稳定，不同任务专家链互不覆盖', () => {
    expect(teamExpertAffinityRole('rev1-t1')).toBe(teamExpertAffinityRole('rev1-t1'));
    expect(teamExpertAffinityRole('rev1-t1')).not.toBe(teamExpertAffinityRole('rev1-t2'));
    expect(teamPeerAffinityRole('rev1-t1')).not.toBe(teamPeerAffinityRole('rev1-t2'));
  });

  it('空标识回落无后缀角色，不产生空命名空间', () => {
    expect(teamLeadAffinityRole('  ')).toBe('team');
    expect(teamExpertAffinityRole('')).toBe('team-expert');
    expect(teamReviewAffinityRole('')).toBe('team-review');
    expect(teamPeerAffinityRole('')).toBe('team-peer');
  });
});
