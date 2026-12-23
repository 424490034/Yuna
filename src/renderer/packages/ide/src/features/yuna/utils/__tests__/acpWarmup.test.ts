// info acpWarmup 测试：pending/触发中转圈；dormant/failed 可点；ready 只读

import { resolveWarmupPillState } from '../../../../../../agent-chat/src/utils/acpWarmup';

describe('resolveWarmupPillState', () => {
  it('pending 或触发中转圈且不可点', () => {
    expect(resolveWarmupPillState({ status: 'pending', triggering: false, canTrigger: true })).toEqual({
      loading: true,
      clickable: false,
    });
    expect(resolveWarmupPillState({ status: 'dormant', triggering: true, canTrigger: true })).toEqual({
      loading: true,
      clickable: false,
    });
  });

  it('dormant/failed 且可触发时可点', () => {
    expect(resolveWarmupPillState({ status: 'dormant', triggering: false, canTrigger: true })).toEqual({
      loading: false,
      clickable: true,
    });
    expect(resolveWarmupPillState({ status: 'failed', triggering: false, canTrigger: true }).clickable).toBe(true);
  });

  it('ready 或不可触发时只读', () => {
    expect(resolveWarmupPillState({ status: 'ready', triggering: false, canTrigger: true })).toEqual({
      loading: false,
      clickable: false,
    });
    expect(resolveWarmupPillState({ status: 'dormant', triggering: false, canTrigger: false }).clickable).toBe(false);
  });
});
