/**
 * formatDuration 测试：mm:ss 与 h:mm:ss 分段展示。
 */

import { formatDuration } from '../../../../../../../agent-chat/src/voice-discussion/utils/formatDuration';

describe('formatDuration', () => {
  it('不足 1 小时：mm:ss 补零两位', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(5)).toBe('00:05');
    expect(formatDuration(65)).toBe('01:05');
    expect(formatDuration(599)).toBe('09:59');
  });

  it('满 1 小时：h:mm:ss（小时不补零，分秒补零两位）', () => {
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3661)).toBe('1:01:01');
    // info 用户实机看到的 533:44（533 分 44 秒）应显示为 8:53:44
    expect(formatDuration(533 * 60 + 44)).toBe('8:53:44');
  });

  it('负数按 0 处理；非整数秒向下取整', () => {
    expect(formatDuration(-3)).toBe('00:00');
    expect(formatDuration(65.9)).toBe('01:05');
  });
});
