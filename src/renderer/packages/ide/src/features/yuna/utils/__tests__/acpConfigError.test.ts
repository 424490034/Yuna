// info acpConfigError 测试：消息优先分类 + code 分类 + unknown

import { classifyConfigSetError } from '../../../../../../agent-chat/src/utils/acpConfigError';

describe('classifyConfigSetError', () => {
  it('按消息识别 command_ack / config_update_in_progress / config_not_observed', () => {
    expect(classifyConfigSetError(new Error('fail: command_ack')).kind).toBe('command_ack');
    expect(classifyConfigSetError(new Error('config_update_in_progress')).kind).toBe(
      'config_update_in_progress',
    );
    expect(classifyConfigSetError(new Error('config_not_observed')).kind).toBe('config_not_observed');
  });

  it('按 code 识别 confirmation_timeout', () => {
    expect(classifyConfigSetError({ code: 'confirmation_timeout' }).kind).toBe('confirmation_timeout');
  });

  it('其他回退 unknown', () => {
    expect(classifyConfigSetError(new Error('boom')).kind).toBe('unknown');
    expect(classifyConfigSetError(undefined).kind).toBe('unknown');
  });

  it('普通对象 message 字段参与分类', () => {
    expect(classifyConfigSetError({ message: 'x command_ack y' }).kind).toBe('command_ack');
    expect(classifyConfigSetError({ message: 'config_update_in_progress' }).kind).toBe('config_update_in_progress');
  });
});
