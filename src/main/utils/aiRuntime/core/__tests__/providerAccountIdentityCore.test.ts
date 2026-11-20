/**
 * providerAccountIdentityCore 测试：账户/设备稳定派生、会话保留、外部形状不改写
 *
 * @jest-environment node
 */

import {
  buildClaudeAccountMetadataUserId,
  deriveProviderAccountUuid,
  deriveProviderDeviceId,
  extractClaudeMetadataSessionId,
  isClaudeAccountMetadataUserId,
  parseClaudeAccountMetadataUserId,
  rebindClaudeAccountMetadataUserId,
} from '../providerAccountIdentityCore';

/** 解析 JSON 元数据 */
function parse(userId: unknown): Record<string, unknown> {
  return JSON.parse(String(userId)) as Record<string, unknown>;
}

describe('账户与设备派生', () => {
  it('同一账户键稳定，不同账户键隔离', () => {
    expect(deriveProviderAccountUuid('key-a')).toBe(deriveProviderAccountUuid('key-a'));
    expect(deriveProviderAccountUuid('key-a')).not.toBe(deriveProviderAccountUuid('key-b'));
    expect(deriveProviderAccountUuid(' key-a ')).toBe(deriveProviderAccountUuid('key-a'));
    expect(deriveProviderAccountUuid('key-a')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('设备标识随安装与账户变化', () => {
    const account = deriveProviderAccountUuid('key-a');
    const device = deriveProviderDeviceId('install-1', account);
    expect(deriveProviderDeviceId('install-1', account)).toBe(device);
    expect(deriveProviderDeviceId('install-2', account)).not.toBe(device);
    expect(deriveProviderDeviceId('install-1', deriveProviderAccountUuid('key-b'))).not.toBe(device);
  });
});

describe('元数据 user_id 构造与解析', () => {
  it('构造 JSON 形状并解析出设备/会话/账户', () => {
    const userId = buildClaudeAccountMetadataUserId({
      installId: 'install-1',
      accountKey: 'key-a',
      sessionId: 'session-1',
    });
    const parsed = parse(userId);
    expect(parsed.session_id).toBe('session-1');
    expect(parsed.account_uuid).toBe(deriveProviderAccountUuid('key-a'));
    expect(parsed.device_id).toBe(
      deriveProviderDeviceId('install-1', deriveProviderAccountUuid('key-a')),
    );
    expect(parseClaudeAccountMetadataUserId(userId)).toEqual({
      sessionId: 'session-1',
      accountUuid: deriveProviderAccountUuid('key-a'),
      deviceId: parsed.device_id,
    });
    expect(isClaudeAccountMetadataUserId(userId)).toBe(true);
  });

  it('外部 opaque / 旧伪装形状不视为可重绑 JSON', () => {
    expect(parseClaudeAccountMetadataUserId('opaque-user-id')).toBeUndefined();
    expect(parseClaudeAccountMetadataUserId('{"foo":"bar"}')).toBeUndefined();
    expect(
      isClaudeAccountMetadataUserId(
        'user_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_account_00000000-0000-0000-0000-000000000000_session_11111111-1111-1111-1111-111111111111',
      ),
    ).toBe(false);
  });
});

describe('rebindClaudeAccountMetadataUserId', () => {
  const base = buildClaudeAccountMetadataUserId({
    installId: 'install-1',
    accountKey: 'key-a',
    sessionId: 'session-1',
  });

  it('轮换后账户维度更新，会话与设备断点保持', () => {
    const rebound = rebindClaudeAccountMetadataUserId(base, {
      installId: 'install-1',
      accountKey: 'key-b',
    });
    const parsed = parse(rebound);
    expect(parsed.account_uuid).toBe(deriveProviderAccountUuid('key-b'));
    expect(parsed.session_id).toBe('session-1');
    expect(parsed.device_id).toBe(
      deriveProviderDeviceId('install-1', deriveProviderAccountUuid('key-b')),
    );
  });

  it('同账户不变，显式会话覆盖生效', () => {
    expect(
      rebindClaudeAccountMetadataUserId(base, { installId: 'install-1', accountKey: 'key-a' }),
    ).toBe(base);
    const overridden = rebindClaudeAccountMetadataUserId(base, {
      installId: 'install-1',
      accountKey: 'key-b',
      sessionId: 'session-2',
    });
    expect(parse(overridden).session_id).toBe('session-2');
  });

  it('非 JSON 形状原样返回', () => {
    const opaque = 'opaque-user-id';
    expect(
      rebindClaudeAccountMetadataUserId(opaque, { installId: 'install-1', accountKey: 'key-b' }),
    ).toBe(opaque);
  });
});

describe('extractClaudeMetadataSessionId', () => {
  it('支持 JSON 与旧伪装形状', () => {
    const userId = buildClaudeAccountMetadataUserId({
      installId: 'install-1',
      accountKey: 'key-a',
      sessionId: 'session-json',
    });
    expect(extractClaudeMetadataSessionId(userId)).toBe('session-json');
    expect(
      extractClaudeMetadataSessionId(
        'user_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_account_00000000-0000-0000-0000-000000000000_session_11111111-1111-1111-1111-111111111111',
      ),
    ).toBe('11111111-1111-1111-1111-111111111111');
    expect(extractClaudeMetadataSessionId('plain')).toBeUndefined();
  });
});
