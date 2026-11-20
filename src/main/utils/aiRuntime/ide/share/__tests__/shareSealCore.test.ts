/**
 * 分享密封包单测
 */
import { createHash } from 'node:crypto';
import {
  openSharePackage,
  sealSharePackage,
  SHARE_PACKAGE_MAGIC,
  SHARE_PACKAGE_VERSION,
  SharePackageError,
} from '../shareSealCore';
import type { ShareSnapshot } from '../shareTypes';
import { createSampleSnapshot } from './helpers/shareFixtures';

/** 捕获可读错误 */
function captureError(run: () => unknown): SharePackageError {
  try {
    run();
  } catch (error) {
    if (error instanceof SharePackageError) return error;
    throw error;
  }
  throw new Error('预期抛出 SharePackageError');
}

/** 构造自定义载荷的密封包 */
function envelopeOf(raw: string, version = SHARE_PACKAGE_VERSION): string {
  const bytes = Buffer.from(raw, 'utf8');
  const checksum = createHash('sha256').update(bytes).digest('hex');
  return `${SHARE_PACKAGE_MAGIC}/${version}\n${bytes.toString('base64url')}\nsha256:${checksum}`;
}

describe('分享密封包格式', () => {
  it('由版本头、载荷、校验三段组成', () => {
    const { text } = sealSharePackage(createSampleSnapshot());
    const lines = text.split('\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`${SHARE_PACKAGE_MAGIC}/${SHARE_PACKAGE_VERSION}`);
    expect(lines[1]).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(lines[2]).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('往返一致', () => {
    const snapshot = createSampleSnapshot();
    const sealed = sealSharePackage(snapshot);
    const opened = openSharePackage(sealed.text);

    expect(opened.formatVersion).toBe(SHARE_PACKAGE_VERSION);
    expect(opened.snapshot).toEqual(snapshot);
  });

  it('容忍 BOM 与 CRLF 换行', () => {
    const sealed = sealSharePackage(createSampleSnapshot());
    const opened = openSharePackage(`\uFEFF${sealed.text.replace(/\n/g, '\r\n')}`);

    expect(opened.snapshot.title).toBe('排查登录问题');
  });

  it('超长载荷可完整往返', () => {
    const snapshot = createSampleSnapshot();
    snapshot.messages[0].content = `前缀${'长'.repeat(200000)}后缀`;
    const opened = openSharePackage(sealSharePackage(snapshot).text);

    expect(opened.snapshot.messages[0].content.length).toBe(snapshot.messages[0].content.length);
    expect(opened.snapshot.messages[0].content.endsWith('后缀')).toBe(true);
  });
});

describe('分享密封包导入校验', () => {
  it('空内容给出可读错误', () => {
    const error = captureError(() => openSharePackage('   '));

    expect(error.code).toBe('EMPTY_PACKAGE');
    expect(error.message).toContain('分享包');
  });

  it('版本头损坏给出可读错误', () => {
    const lines = sealSharePackage(createSampleSnapshot()).text.split('\n');
    lines[0] = 'NOT-A-SHARE/1';
    const error = captureError(() => openSharePackage(lines.join('\n')));

    expect(error.code).toBe('MALFORMED_HEADER');
    expect(error.message).toContain('版本头');
  });

  it('版本不兼容给出可读错误', () => {
    const unsupportedVersion = 999;
    const text = envelopeOf(JSON.stringify(createSampleSnapshot()), unsupportedVersion);
    const error = captureError(() => openSharePackage(text));

    expect(error.code).toBe('UNSUPPORTED_VERSION');
    expect(error.message).toContain(String(unsupportedVersion));
    expect(error.message).toContain(String(SHARE_PACKAGE_VERSION));
  });

  it('缺少校验段给出可读错误', () => {
    const lines = sealSharePackage(createSampleSnapshot()).text.split('\n');
    const error = captureError(() => openSharePackage(lines.slice(0, 2).join('\n')));

    expect(error.code).toBe('MALFORMED_PACKAGE');
    expect(error.message).toContain('校验');
  });

  it('载荷被篡改时校验失败', () => {
    const lines = sealSharePackage(createSampleSnapshot()).text.split('\n');
    const payload = lines[1];
    const changed = `${payload.slice(0, 4)}${payload[4] === 'A' ? 'B' : 'A'}${payload.slice(5)}`;
    const error = captureError(() => openSharePackage([lines[0], changed, lines[2]].join('\n')));

    expect(error.code).toBe('CHECKSUM_MISMATCH');
    expect(error.message).toContain('校验');
  });

  it('载荷编码非法给出可读错误', () => {
    const lines = sealSharePackage(createSampleSnapshot()).text.split('\n');
    const error = captureError(() => openSharePackage([lines[0], '***', lines[2]].join('\n')));

    expect(error.code).toBe('INVALID_ENCODING');
    expect(error.message).toContain('编码');
  });

  it('校验段格式非法给出可读错误', () => {
    const lines = sealSharePackage(createSampleSnapshot()).text.split('\n');
    const error = captureError(() => openSharePackage([lines[0], lines[1], 'sha256:xyz'].join('\n')));

    expect(error.code).toBe('MALFORMED_CHECKSUM');
    expect(error.message).toContain('校验');
  });

  it('载荷不是合法 JSON 给出可读错误', () => {
    const error = captureError(() => openSharePackage(envelopeOf('not-json')));

    expect(error.code).toBe('INVALID_PAYLOAD');
    expect(error.message).toContain('载荷');
  });

  it('载荷结构版本不兼容给出可读错误', () => {
    const snapshot: ShareSnapshot = { ...createSampleSnapshot(), schemaVersion: 99 };
    const error = captureError(() => openSharePackage(envelopeOf(JSON.stringify(snapshot))));

    expect(error.code).toBe('INVALID_PAYLOAD');
    expect(error.message).toContain('载荷版本');
  });

  it('载荷结构缺失给出可读错误', () => {
    const error = captureError(() =>
      openSharePackage(envelopeOf(JSON.stringify({ schema: 'yuna-session-share', schemaVersion: 1 }))),
    );

    expect(error.code).toBe('INVALID_PAYLOAD');
    expect(error.message).toContain('载荷');
  });
});

describe('分享密封包体积上限', () => {
  it('超限载荷拒绝密封', () => {
    const error = captureError(() => sealSharePackage(createSampleSnapshot(), { maxPayloadBytes: 64 }));

    expect(error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(error.message).toContain('上限');
  });

  it('超限载荷拒绝导入', () => {
    const text = sealSharePackage(createSampleSnapshot()).text;
    const error = captureError(() => openSharePackage(text, { maxPayloadBytes: 64 }));

    expect(error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(error.message).toContain('上限');
  });
});
