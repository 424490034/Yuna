import {
  assertTrustedExtensionIdentity,
  isTrustedExtensionId,
  parseTrustedExtensionIds,
} from '../extensionTrust';
import {
  assertExtensionOrigin,
  isClientOriginValid,
  isFirefoxSourceUuid,
  isValidExtensionId,
} from '../security';

/** 合法 Chromium 扩展 ID */
const CHROME_ID = 'a'.repeat(32);
/** 合法 Firefox 来源 UUID */
const FIREFOX_UUID = '123e4567-e89b-42d3-a456-426614174000';
/** 官方 Firefox 清单 ID */
const FIREFOX_MANIFEST_ID = 'download-bridge@yuna.local';

describe('扩展 ID 格式', () => {
  it('Chrome/Edge 仅接受 32 位 a-p', () => {
    expect(isValidExtensionId('chromium', CHROME_ID)).toBe(true);
    expect(isValidExtensionId('edge', CHROME_ID)).toBe(true);
    expect(isValidExtensionId('chromium', 'a'.repeat(31))).toBe(false);
    expect(isValidExtensionId('chromium', `${'a'.repeat(31)}z`)).toBe(false);
    expect(isValidExtensionId('chromium', 'A'.repeat(32))).toBe(false);
  });

  it('Firefox 接受标准 UUID 与清单 ID', () => {
    expect(isValidExtensionId('firefox', FIREFOX_UUID)).toBe(true);
    expect(isValidExtensionId('firefox', FIREFOX_MANIFEST_ID)).toBe(true);
    expect(isValidExtensionId('firefox', 'not-a-uuid')).toBe(false);
  });
});

describe('来源与扩展 ID 绑定', () => {
  it('Chromium 来源主机必须等于扩展 ID', () => {
    expect(
      assertExtensionOrigin({
        origin: `chrome-extension://${CHROME_ID}`,
        browser: 'chromium',
        extensionId: CHROME_ID,
      }),
    ).toBe(`chrome-extension://${CHROME_ID}`);
    expect(() =>
      assertExtensionOrigin({
        origin: `chrome-extension://${'b'.repeat(32)}`,
        browser: 'chromium',
        extensionId: CHROME_ID,
      }),
    ).toThrow('扩展 ID 与来源不一致');
  });

  it('Firefox UUID 必须与来源主机一致', () => {
    expect(
      assertExtensionOrigin({
        origin: `moz-extension://${FIREFOX_UUID}`,
        browser: 'firefox',
        extensionId: FIREFOX_UUID,
      }),
    ).toBe(`moz-extension://${FIREFOX_UUID}`);
    expect(() =>
      assertExtensionOrigin({
        origin:
          'moz-extension://11111111-2222-3333-4444-555555555555',
        browser: 'firefox',
        extensionId: FIREFOX_UUID,
      }),
    ).toThrow('Firefox 扩展 ID 与来源不一致');
  });

  it('Firefox 清单 ID 不能作为来源别名', () => {
    const origin = `moz-extension://${FIREFOX_UUID}`;
    expect(() =>
      assertExtensionOrigin({
        origin,
        browser: 'firefox',
        extensionId: FIREFOX_MANIFEST_ID,
      }),
    ).toThrow('Firefox 扩展身份必须使用来源 UUID');
    expect(
      isClientOriginValid({
        origin,
        browser: 'firefox',
        extensionId: FIREFOX_UUID,
        storedOrigin: origin,
      }),
    ).toBe(true);
  });
});

describe('受信扩展 ID 列表', () => {
  it('解析并去重受信列表', () => {
    expect(
      parseTrustedExtensionIds(`${CHROME_ID}, ${FIREFOX_UUID};${CHROME_ID}`),
    ).toEqual([CHROME_ID, FIREFOX_UUID]);
    expect(parseTrustedExtensionIds('')).toEqual([]);
    expect(() => parseTrustedExtensionIds('invalid-id')).toThrow(
      '受信扩展 ID 格式不合法',
    );
  });

  it('未配置列表时仅校验格式', () => {
    expect(isTrustedExtensionId([], 'chromium', CHROME_ID)).toBe(true);
    expect(isTrustedExtensionId(undefined, 'chromium', 'invalid')).toBe(false);
  });

  it('Firefox 清单 ID 不作为来源 UUID 白名单', () => {
    expect(isFirefoxSourceUuid(FIREFOX_UUID)).toBe(true);
    expect(isFirefoxSourceUuid(FIREFOX_MANIFEST_ID)).toBe(false);
    expect(
      isTrustedExtensionId([FIREFOX_MANIFEST_ID], 'firefox', FIREFOX_UUID),
    ).toBe(true);
    expect(
      isTrustedExtensionId([CHROME_ID], 'firefox', FIREFOX_UUID),
    ).toBe(true);
  });

  it('配置 Firefox UUID 后严格匹配来源', () => {
    const otherFirefoxId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(
      isTrustedExtensionId([FIREFOX_UUID], 'firefox', FIREFOX_UUID),
    ).toBe(true);
    expect(
      isTrustedExtensionId([FIREFOX_UUID], 'firefox', otherFirefoxId),
    ).toBe(false);
  });

  it('Firefox 清单 ID 受信时接受来源 UUID', () => {
    expect(
      assertTrustedExtensionIdentity({
        origin: `moz-extension://${FIREFOX_UUID}`,
        browser: 'firefox',
        extensionId: FIREFOX_UUID,
        trusted: [FIREFOX_MANIFEST_ID],
      }),
    ).toBe(`moz-extension://${FIREFOX_UUID}`);
  });

  it('配置列表后拒绝未知扩展', () => {
    expect(isTrustedExtensionId([CHROME_ID], 'chromium', CHROME_ID)).toBe(true);
    expect(isTrustedExtensionId([CHROME_ID], 'chromium', 'b'.repeat(32))).toBe(
      false,
    );
    expect(() =>
      assertTrustedExtensionIdentity({
        origin: `chrome-extension://${'b'.repeat(32)}`,
        browser: 'chromium',
        extensionId: 'b'.repeat(32),
        trusted: [CHROME_ID],
      }),
    ).toThrow('扩展 ID 不在受信列表');
  });

  it('拒绝伪造来源与未知 ID', () => {
    expect(() =>
      assertTrustedExtensionIdentity({
        origin: 'https://example.com',
        browser: 'chromium',
        extensionId: CHROME_ID,
        trusted: [CHROME_ID],
      }),
    ).toThrow('扩展来源无效');
    const otherFirefoxId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(() =>
      assertTrustedExtensionIdentity({
        origin: `moz-extension://${otherFirefoxId}`,
        browser: 'firefox',
        extensionId: otherFirefoxId,
        trusted: [FIREFOX_UUID],
      }),
    ).toThrow('扩展 ID 不在受信列表');
  });
});
