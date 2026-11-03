/**
 * @jest-environment node
 */
// info QqAdapter 三档访问控制测试：解析 custom.qq_access 并按 c2c/group 档位判定放行

jest.mock('electron', () => ({
  net: { fetch: jest.fn() },
  app: {
    getPath: () => '/tmp',
    getName: () => 'yuan-platform-test',
    getVersion: () => '0.0.0-test',
    isReady: () => true,
    on: () => {},
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { isQqAccessAllowed, parseQqAccessPolicy } from '../QqAdapter';

describe('parseQqAccessPolicy', () => {
  it('缺省 qq_access 时沿用历史语义 open/open（存量 bot 升级不失效）', () => {
    expect(parseQqAccessPolicy(undefined)).toEqual({ c2c: 'open', group: 'open' });
    expect(parseQqAccessPolicy({})).toEqual({ c2c: 'open', group: 'open' });
  });

  it('缺失 qq_access 时空白名单也放行', () => {
    const policy = parseQqAccessPolicy({});
    expect(
      isQqAccessAllowed({ mode: policy.c2c, allowedIds: [], chatId: 'c2c:openid-1' }),
    ).toBe(true);
    expect(
      isQqAccessAllowed({ mode: policy.group, allowedIds: [], chatId: 'group:gid-1' }),
    ).toBe(true);
  });

  it('显式 allowlist 空名单时拒绝（三档仅在显式写入后启用）', () => {
    const policy = parseQqAccessPolicy({
      qq_access: JSON.stringify({ c2c: 'allowlist', group: 'allowlist' }),
    });
    expect(
      isQqAccessAllowed({ mode: policy.c2c, allowedIds: [], chatId: 'c2c:openid-1' }),
    ).toBe(false);
    expect(
      isQqAccessAllowed({ mode: policy.group, allowedIds: [], chatId: 'group:gid-1' }),
    ).toBe(false);
  });

  it('读取 qq_access JSON 中的 c2c / group 档位', () => {
    const policy = parseQqAccessPolicy({
      qq_access: JSON.stringify({ c2c: 'open', group: 'disabled' }),
    });
    expect(policy).toEqual({ c2c: 'open', group: 'disabled' });
  });

  it('单档缺失时另一档独立生效', () => {
    const policy = parseQqAccessPolicy({
      qq_access: JSON.stringify({ group: 'open' }),
    });
    expect(policy).toEqual({ c2c: 'allowlist', group: 'open' });
  });

  it('非法档位与损坏 JSON 回落 allowlist（失败关闭）', () => {
    expect(parseQqAccessPolicy({ qq_access: '{oops' })).toEqual({ c2c: 'allowlist', group: 'allowlist' });
    expect(
      parseQqAccessPolicy({ qq_access: JSON.stringify({ c2c: 'everyone', group: 1 }) }),
    ).toEqual({ c2c: 'allowlist', group: 'allowlist' });
  });
});

describe('isQqAccessAllowed 三档矩阵', () => {
  const base = {
    allowedIds: ['c2c:openid-1', 'group:gid-1', 'u-1'],
    chatId: 'c2c:openid-1',
    rawId: 'openid-1',
    userId: 'u-1',
  };

  it('open：空白名单也放行', () => {
    expect(isQqAccessAllowed({ ...base, mode: 'open', allowedIds: [] })).toBe(true);
  });

  it('disabled：命中白名单也拒绝', () => {
    expect(isQqAccessAllowed({ ...base, mode: 'disabled' })).toBe(false);
  });

  it('allowlist：空白名单全拒', () => {
    expect(isQqAccessAllowed({ ...base, mode: 'allowlist', allowedIds: [] })).toBe(false);
  });

  it('allowlist：会话 id 命中放行', () => {
    expect(isQqAccessAllowed({ ...base, mode: 'allowlist' })).toBe(true);
  });

  it('allowlist：裸 id 命中放行', () => {
    expect(
      isQqAccessAllowed({ ...base, mode: 'allowlist', allowedIds: ['openid-1'], chatId: 'c2c:other' }),
    ).toBe(true);
  });

  it('allowlist：用户白名单命中放行', () => {
    expect(
      isQqAccessAllowed({ ...base, mode: 'allowlist', allowedIds: ['u-1'], chatId: 'c2c:other', rawId: 'other' }),
    ).toBe(true);
  });

  it('allowlist：全部未命中拒绝', () => {
    expect(
      isQqAccessAllowed({
        mode: 'allowlist',
        allowedIds: ['c2c:someone-else'],
        chatId: 'c2c:openid-1',
        rawId: 'openid-1',
        userId: 'u-1',
      }),
    ).toBe(false);
  });

  it('group 档位独立于 c2c：group open 时群消息放行', () => {
    expect(
      isQqAccessAllowed({
        mode: 'open',
        allowedIds: [],
        chatId: 'group:gid-1',
        rawId: 'gid-1',
      }),
    ).toBe(true);
  });

  it('group 档位 allowlist：群号命中放行、空白名单拒绝', () => {
    const group = { chatId: 'group:gid-1', rawId: 'gid-1' };
    expect(isQqAccessAllowed({ ...group, mode: 'allowlist', allowedIds: ['gid-1'] })).toBe(true);
    expect(isQqAccessAllowed({ ...group, mode: 'allowlist', allowedIds: [] })).toBe(false);
  });
});
