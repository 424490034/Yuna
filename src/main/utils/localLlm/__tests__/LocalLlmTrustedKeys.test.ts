/**
 * 本地 LLM 受信公钥资源解析、加载与运行时接线测试。
 *
 * @jest-environment node
 */

import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  loadLocalLlmTrustedKeys,
  loadLocalLlmTrustedKeysFromApp,
  parseLocalLlmTrustedKeys,
  resolveLocalLlmTrustedKeysPath,
} from '../LocalLlmTrustedKeys';
import { verifyLocalLlmManifestSignature } from '../moduleSignature';
import { createTestModuleKey } from './helpers/moduleFixture';

// 测试使用的模块清单原始字节
const MANIFEST_BYTES = Buffer.from('{\n  "moduleId": "test.local-llm"\n}\n', 'utf8');

// 测试使用的第一组 Ed25519 密钥
const primaryKey = createTestModuleKey('primary-key');

// 测试使用的第二组 Ed25519 密钥，用于验证 base64 SPKI 形态
const secondaryKey = createTestModuleKey('secondary-key');

// 用例创建的临时目录，结束后统一清理
const tempRoots: string[] = [];

// 创建临时目录并记录以便清理
async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'local-llm-trusted-keys-'));
  tempRoots.push(root);
  return root;
}

// 生成受信公钥资源文本
function buildResourceText(keys: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    ...extra,
    keys,
  });
}

// 为指定密钥构造签名文本
function signManifestText(keyId: string, privateKey: Parameters<typeof sign>[2]): string {
  return JSON.stringify({
    algorithm: 'ed25519',
    keyId,
    signature: sign(null, MANIFEST_BYTES, privateKey).toString('base64'),
  });
}

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('parseLocalLlmTrustedKeys', () => {
  it('同时接受 SPKI PEM 与 SPKI DER base64 两种公钥形态并可完成验签', () => {
    const parsed = parseLocalLlmTrustedKeys(
      buildResourceText([
        { keyId: primaryKey.keyId, publicKey: primaryKey.publicKeyPem },
        { keyId: secondaryKey.keyId, publicKey: secondaryKey.publicKeyBase64 },
      ]),
    );
    expect(Object.keys(parsed).sort()).toEqual([primaryKey.keyId, secondaryKey.keyId].sort());
    expect(parsed[primaryKey.keyId]).toBe(primaryKey.publicKeyPem.trim());
    expect(parsed[secondaryKey.keyId]).toBe(secondaryKey.publicKeyBase64);
    const primaryVerify = verifyLocalLlmManifestSignature({
      manifestBytes: MANIFEST_BYTES,
      signatureText: signManifestText(primaryKey.keyId, primaryKey.privateKey),
      trustedPublicKeys: parsed,
    });
    expect(primaryVerify.ok).toBe(true);
    const secondaryVerify = verifyLocalLlmManifestSignature({
      manifestBytes: MANIFEST_BYTES,
      signatureText: signManifestText(secondaryKey.keyId, secondaryKey.privateKey),
      trustedPublicKeys: parsed,
    });
    expect(secondaryVerify.ok).toBe(true);
  });

  it('接受带可选说明字段与首尾空白的 PEM 公钥', () => {
    const parsed = parseLocalLlmTrustedKeys(
      buildResourceText(
        [{ keyId: primaryKey.keyId, publicKey: `  \n${primaryKey.publicKeyPem}\n  ` }],
        { description: '开发验收公钥' },
      ),
    );
    expect(parsed[primaryKey.keyId]).toBe(primaryKey.publicKeyPem.trim());
  });

  it('拒绝非法 JSON、未知字段、空 keys、非法 keyId 与非法公钥并返回空表', () => {
    // 非 Ed25519 公钥，用于验证算法类型校验
    const ecPublicKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString();
    const privateKeyPem = primaryKey.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();
    const validEntry = { keyId: primaryKey.keyId, publicKey: primaryKey.publicKeyPem };
    const invalidTexts: Array<[string, string]> = [
      ['非法 JSON', '{"version": 1, "keys": ['],
      ['非对象根节点', '[]'],
      ['缺少 version', JSON.stringify({ keys: [validEntry] })],
      ['未知版本', JSON.stringify({ version: 2, keys: [validEntry] })],
      ['未知顶层字段', buildResourceText([validEntry], { extra: true })],
      ['非字符串说明', buildResourceText([validEntry], { description: 1 })],
      ['超长说明', buildResourceText([validEntry], { description: 'a'.repeat(501) })],
      ['keys 非数组', JSON.stringify({ version: 1, keys: {} })],
      ['空 keys', buildResourceText([])],
      ['未知条目字段', buildResourceText([{ ...validEntry, extra: true }])],
      ['缺少公钥', buildResourceText([{ keyId: primaryKey.keyId }])],
      ['非字符串 keyId', buildResourceText([{ keyId: 1, publicKey: primaryKey.publicKeyPem }])],
      ['空 keyId', buildResourceText([{ keyId: '', publicKey: primaryKey.publicKeyPem }])],
      ['含空格的 keyId', buildResourceText([{ keyId: 'bad key', publicKey: primaryKey.publicKeyPem }])],
      ['超长 keyId', buildResourceText([{ keyId: `k${'a'.repeat(128)}`, publicKey: primaryKey.publicKeyPem }])],
      ['保留属性名 keyId', buildResourceText([{ keyId: 'constructor', publicKey: primaryKey.publicKeyPem }])],
      ['重复 keyId', buildResourceText([validEntry, validEntry])],
      ['非字符串公钥', buildResourceText([{ keyId: primaryKey.keyId, publicKey: 1 }])],
      ['非法公钥文本', buildResourceText([{ keyId: primaryKey.keyId, publicKey: 'not-a-key' }])],
      ['非 Ed25519 公钥', buildResourceText([{ keyId: primaryKey.keyId, publicKey: ecPublicKey }])],
      ['私钥 PEM 作为公钥', buildResourceText([{ keyId: primaryKey.keyId, publicKey: privateKeyPem }])],
      ['非法 base64 公钥', buildResourceText([{ keyId: primaryKey.keyId, publicKey: '@@@@' }])],
    ];
    for (const [, text] of invalidTexts) {
      const parsed = parseLocalLlmTrustedKeys(text);
      expect(Object.keys(parsed)).toHaveLength(0);
    }
  });
});

describe('resolveLocalLlmTrustedKeysPath', () => {
  it('开发态使用 appPath/resources，打包态使用 resourcesPath/resources', () => {
    const appPath = path.join('virtual-app');
    const resourcesPath = path.join('virtual-resources');
    const expectedTail = path.join('resources', 'local-llm', 'trusted-keys.json');
    expect(
      resolveLocalLlmTrustedKeysPath({ appPath, isPackaged: false, resourcesPath }),
    ).toBe(path.join(appPath, expectedTail));
    expect(
      resolveLocalLlmTrustedKeysPath({ appPath, isPackaged: true, resourcesPath }),
    ).toBe(path.join(resourcesPath, expectedTail));
  });
});

describe('loadLocalLlmTrustedKeys', () => {
  it('从真实临时文件读取并解析受信公钥', async () => {
    const root = await makeTempRoot();
    const filePath = path.join(root, 'trusted-keys.json');
    await writeFile(
      filePath,
      buildResourceText([{ keyId: primaryKey.keyId, publicKey: primaryKey.publicKeyPem }]),
      'utf8',
    );
    const loaded = loadLocalLlmTrustedKeys({ filePath });
    expect(loaded).toEqual({ [primaryKey.keyId]: primaryKey.publicKeyPem.trim() });
    const verified = verifyLocalLlmManifestSignature({
      manifestBytes: MANIFEST_BYTES,
      signatureText: signManifestText(primaryKey.keyId, primaryKey.privateKey),
      trustedPublicKeys: loaded,
    });
    expect(verified.ok).toBe(true);
  });

  it('缺失文件与非法内容都返回空表且不抛异常', async () => {
    const root = await makeTempRoot();
    const missingPath = path.join(root, 'missing', 'trusted-keys.json');
    expect(loadLocalLlmTrustedKeys({ filePath: missingPath })).toEqual({});
    const invalidPath = path.join(root, 'invalid.json');
    await writeFile(invalidPath, '{not-json', 'utf8');
    expect(loadLocalLlmTrustedKeys({ filePath: invalidPath })).toEqual({});
    const throwingRead = (): string => {
      throw new Error('read failed');
    };
    expect(loadLocalLlmTrustedKeys({ filePath: invalidPath, readFile: throwingRead })).toEqual({});
  });

  it('使用注入的读取实现并传入解析出的路径', () => {
    const seenPaths: string[] = [];
    const loaded = loadLocalLlmTrustedKeys({
      filePath: 'virtual/trusted-keys.json',
      readFile: (filePath) => {
        seenPaths.push(filePath);
        return buildResourceText([
          { keyId: secondaryKey.keyId, publicKey: secondaryKey.publicKeyBase64 },
        ]);
      },
    });
    expect(seenPaths).toEqual(['virtual/trusted-keys.json']);
    expect(loaded).toEqual({ [secondaryKey.keyId]: secondaryKey.publicKeyBase64 });
  });
});

describe('loadLocalLlmTrustedKeysFromApp', () => {
  it('按开发态与打包态资源位置加载，缺失时返回空表', async () => {
    const root = await makeTempRoot();
    const appRoot = path.join(root, 'app');
    const resourcesRoot = path.join(root, 'resources-root');
    const resourceBody = buildResourceText([
      { keyId: primaryKey.keyId, publicKey: primaryKey.publicKeyPem },
    ]);
    await mkdir(path.join(appRoot, 'resources', 'local-llm'), { recursive: true });
    await writeFile(path.join(appRoot, 'resources', 'local-llm', 'trusted-keys.json'), resourceBody, 'utf8');
    await mkdir(path.join(resourcesRoot, 'resources', 'local-llm'), { recursive: true });
    await writeFile(
      path.join(resourcesRoot, 'resources', 'local-llm', 'trusted-keys.json'),
      resourceBody,
      'utf8',
    );
    const devKeys = loadLocalLlmTrustedKeysFromApp({ appPath: appRoot, isPackaged: false });
    expect(devKeys[primaryKey.keyId]).toBe(primaryKey.publicKeyPem.trim());
    const packagedKeys = loadLocalLlmTrustedKeysFromApp({
      appPath: root,
      isPackaged: true,
      resourcesPath: resourcesRoot,
    });
    expect(packagedKeys[primaryKey.keyId]).toBe(primaryKey.publicKeyPem.trim());
    const missingKeys = loadLocalLlmTrustedKeysFromApp({
      appPath: path.join(root, 'absent'),
      isPackaged: false,
    });
    expect(missingKeys).toEqual({});
  });

  it('仓库随包资源包含 Windows 正式发布公钥且不包含私钥', async () => {
    const resourcePath = path.resolve(__dirname, '../../../../../resources/local-llm/trusted-keys.json');
    const text = await readFile(resourcePath, 'utf8');
    expect(text).not.toContain('PRIVATE KEY');
    const loaded = loadLocalLlmTrustedKeys({ filePath: resourcePath });
    expect(typeof loaded['yuna-local-llm-release-win-20261220']).toBe('string');
    expect(loaded['yuna-local-llm-dev-20261219']).toBeUndefined();
  });
});
