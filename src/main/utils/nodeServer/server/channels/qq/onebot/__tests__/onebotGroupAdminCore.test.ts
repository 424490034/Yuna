/**
 * onebotGroupAdminCore 单测：命令别名、参数校验与动作映射。
 */

import {
  buildGroupAdminAction,
  parseGroupAdminCommand,
  validateGroupAdminArgs,
} from '../onebotGroupAdminCore';

describe('parseGroupAdminCommand', () => {
  it('识别中英文别名', () => {
    expect(parseGroupAdminCommand('/禁言 123456 5')).toEqual({
      name: 'mute',
      args: ['123456', '5'],
    });
    expect(parseGroupAdminCommand('/mute 123456')).toEqual({
      name: 'mute',
      args: ['123456'],
    });
    expect(parseGroupAdminCommand('/设管理 123456')?.name).toBe('setAdmin');
    expect(parseGroupAdminCommand('/撤管理 123456')?.name).toBe('unsetAdmin');
  });

  it('非群管命令返回 null', () => {
    expect(parseGroupAdminCommand('/help')).toBeNull();
    expect(parseGroupAdminCommand('禁言 123456')).toBeNull();
    expect(parseGroupAdminCommand('/')).toBeNull();
  });
});

describe('validateGroupAdminArgs', () => {
  it('禁言默认 10 分钟并收敛上限', () => {
    const defaulted = validateGroupAdminArgs('mute', ['123456']);
    expect(defaulted).toEqual({
      ok: true,
      value: { kind: 'mute', userId: '123456', minutes: 10 },
    });
    const clamped = validateGroupAdminArgs('mute', ['123456', '99999']);
    expect(clamped.ok && clamped.value.kind === 'mute' && clamped.value.minutes).toBe(
      1440,
    );
  });

  it('QQ 号非法时拒绝', () => {
    expect(validateGroupAdminArgs('kick', ['abc']).ok).toBe(false);
    expect(validateGroupAdminArgs('unmute', []).ok).toBe(false);
  });

  it('公告/名片/头衔要求文本', () => {
    expect(validateGroupAdminArgs('notice', []).ok).toBe(false);
    expect(validateGroupAdminArgs('notice', ['维护', '通知'])).toEqual({
      ok: true,
      value: { kind: 'notice', content: '维护 通知' },
    });
    expect(validateGroupAdminArgs('card', ['123456']).ok).toBe(false);
    expect(validateGroupAdminArgs('title', ['123456', '活跃'])).toEqual({
      ok: true,
      value: { kind: 'title', userId: '123456', title: '活跃' },
    });
  });

  it('精华要求消息 ID', () => {
    expect(validateGroupAdminArgs('essence', ['0']).ok).toBe(false);
    expect(validateGroupAdminArgs('essence', ['42'])).toEqual({
      ok: true,
      value: { kind: 'essence', messageId: 42 },
    });
  });
});

describe('buildGroupAdminAction', () => {
  it('禁言/解禁映射 set_group_ban', () => {
    expect(
      buildGroupAdminAction({ kind: 'mute', userId: '123456', minutes: 5 }, 100),
    ).toEqual({
      action: 'set_group_ban',
      params: { group_id: 100, user_id: 123456, duration: 300 },
    });
    expect(buildGroupAdminAction({ kind: 'unmute', userId: '123456' }, 100)).toEqual({
      action: 'set_group_ban',
      params: { group_id: 100, user_id: 123456, duration: 0 },
    });
  });

  it('管理员/头衔/名片映射对应 action', () => {
    expect(
      buildGroupAdminAction({ kind: 'setAdmin', userId: '123456' }, 100).action,
    ).toBe('set_group_admin');
    expect(
      buildGroupAdminAction({ kind: 'title', userId: '123456', title: '活跃' }, 100)
        .params,
    ).toEqual({ group_id: 100, user_id: 123456, special_title: '活跃' });
    expect(
      buildGroupAdminAction({ kind: 'card', userId: '123456', card: '新人' }, 100)
        .params,
    ).toEqual({ group_id: 100, user_id: 123456, card: '新人' });
  });

  it('清屏使用伪动作由执行层展开', () => {
    expect(buildGroupAdminAction({ kind: 'clear', count: 20 }, 100)).toEqual({
      action: 'clear_group_messages',
      params: { group_id: 100, count: 20 },
    });
  });
});
