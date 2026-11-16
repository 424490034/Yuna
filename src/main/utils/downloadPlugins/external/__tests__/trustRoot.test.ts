/**
 * @jest-environment node
 */
import { generateKeyPairSync } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadTrustedPluginKeys,
  resolveTrustRoot,
} from '../trustRoot';

/** 创建测试可信密钥文件内容 */
const createTrustKeys = (): string => {
  const pair = generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();
  return JSON.stringify({
    version: 1,
    keys: [
      {
        keyId: 'test-trust-key',
        algorithm: 'ed25519',
        publicKey,
      },
    ],
  });
};

describe('plugin trust root', () => {
  let root = '';

  beforeEach(async () => {
    root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-trust-root-'));
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('默认使用内置只读信任锚', () => {
    const resolution = resolveTrustRoot({
      packaged: true,
      overridePath: '',
    });
    expect(resolution.status).toBe('ok');
    expect(resolution.source).toBe('builtin');
    expect(resolution.keyIds.length).toBeGreaterThan(0);
    expect(loadTrustedPluginKeys().length).toBeGreaterThan(0);
  });

  it('打包环境忽略开发环境覆盖文件', async () => {
    const file = path.join(root, 'trusted-keys.json');
    await fsp.writeFile(file, createTrustKeys(), 'utf8');
    const resolution = resolveTrustRoot({
      packaged: true,
      overridePath: file,
    });
    expect(resolution.source).toBe('builtin');
    expect(resolution.keyIds).not.toContain('test-trust-key');
  });

  it('开发环境允许绝对路径受控覆盖', async () => {
    const file = path.join(root, 'trusted-keys.json');
    await fsp.writeFile(file, createTrustKeys(), 'utf8');
    const resolution = resolveTrustRoot({
      packaged: false,
      overridePath: file,
    });
    expect(resolution.status).toBe('ok');
    expect(resolution.source).toBe('development-override');
    expect(resolution.keyIds).toEqual(['test-trust-key']);
  });

  it('覆盖文件缺失时失败关闭', () => {
    const resolution = resolveTrustRoot({
      packaged: false,
      overridePath: path.join(root, 'missing.json'),
    });
    expect(resolution.status).toBe('missing');
    expect(resolution.keys).toEqual([]);
    expect(resolution.error).toContain('不存在');
  });

  it('覆盖文件损坏时失败关闭', async () => {
    const file = path.join(root, 'broken.json');
    await fsp.writeFile(file, '{ not json', 'utf8');
    const resolution = resolveTrustRoot({
      packaged: false,
      overridePath: file,
    });
    expect(resolution.status).toBe('invalid');
    expect(resolution.keys).toEqual([]);
    expect(resolution.error).toContain('合法 JSON');
  });

  it('禁止相对路径与 cwd 回退', async () => {
    await fsp.writeFile(
      path.join(root, 'relative.json'),
      createTrustKeys(),
      'utf8',
    );
    const resolution = resolveTrustRoot({
      packaged: false,
      overridePath: 'relative.json',
    });
    expect(resolution.status).toBe('invalid');
    expect(resolution.keys).toEqual([]);
    expect(resolution.error).toContain('绝对路径');
  });

  it('内置信任锚损坏时失败关闭', () => {
    const resolution = resolveTrustRoot({
      packaged: true,
      overridePath: '',
      builtinRaw: { version: 1, keys: [] },
    });
    expect(resolution.status).toBe('invalid');
    expect(resolution.keys).toEqual([]);
  });
});
