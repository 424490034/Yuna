/**
 * @jest-environment node
 */
import { createHash, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 扩展资源目录 */
const EXTENSION_DIR = path.join(
  process.cwd(),
  'resources/download-extension',
);

/** 读取 JSON 文件 */
const readJson = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(path.join(EXTENSION_DIR, file), 'utf8')) as Record<
    string,
    unknown
  >;

/**
 * 从公钥推导 Chromium 扩展 ID
 * @param publicKeyBase64 Base64 编码的 SPKI 公钥
 * @returns 扩展 ID
 */
const computeExtensionId = (publicKeyBase64: string): string => {
  const digest = createHash('sha256')
    .update(Buffer.from(publicKeyBase64, 'base64'))
    .digest('hex')
    .slice(0, 32);
  return Array.from(digest)
    .map((nibble) => String.fromCharCode(97 + Number.parseInt(nibble, 16)))
    .join('');
};

describe('扩展发布身份绑定', () => {
  it('Chrome/Edge 固定公钥推导的扩展 ID 与登记一致', () => {
    const manifest = readJson('manifest.chrome.json');
    const identity = readJson('extension-id.json');
    const key = manifest.key;
    expect(typeof key).toBe('string');
    const extensionId = computeExtensionId(key as string);
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    expect(identity.chrome).toBe(extensionId);
    expect(identity.edge).toBe(extensionId);
  });

  it('Chrome 公钥可解析为非对称密钥', () => {
    const manifest = readJson('manifest.chrome.json');
    const publicKey = createPublicKey({
      key: Buffer.from(manifest.key as string, 'base64'),
      format: 'der',
      type: 'spki',
    });
    expect(publicKey.asymmetricKeyType).toBe('rsa');
  });

  it('Firefox 固定附加组件 ID 与登记一致', () => {
    const manifest = readJson('manifest.firefox.json');
    const identity = readJson('extension-id.json');
    const gecko = manifest.browser_specific_settings as {
      gecko?: { id?: string };
    };
    expect(gecko.gecko?.id).toBe(identity.firefox);
  });

  it('清单版本与根 package.json 一致', () => {
    const packageJson = JSON.parse(
      readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
    ) as { version: string };
    expect(readJson('manifest.chrome.json').version).toBe(packageJson.version);
    expect(readJson('manifest.firefox.json').version).toBe(packageJson.version);
  });
});
