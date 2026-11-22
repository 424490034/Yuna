import { generateKeyPairSync, sign } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { computePackageDigest } from '../../../main/utils/downloadPlugins/external/packageDigest';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import {
  PLUGIN_SIGNATURE_FILE,
  buildPluginSignaturePayload,
} from '../../core/plugins/signature';

/** 测试密钥对 */
export interface TestKeyPair {
  /** 密钥标识 */
  keyId: string;
  /** 公钥 PEM */
  publicKey: string;
  /** 私钥 PEM */
  privateKey: string;
}

/** 创建测试密钥对 */
export const createTestKeyPair = (keyId = 'test-plugin-key'): TestKeyPair => {
  const pair = generateKeyPairSync('ed25519');
  return {
    keyId,
    publicKey: pair.publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString(),
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  };
};

/** 构造可信密钥 */
export const toTrustedKey = (pair: TestKeyPair): TrustedPluginKey => ({
  keyId: pair.keyId,
  publicKey: pair.publicKey,
});

/** 构造信任锚 */
export const createTrustAnchor = (pairs: TestKeyPair[]) => ({
  version: 1,
  keys: pairs.map((pair) => ({
    keyId: pair.keyId,
    algorithm: 'ed25519',
    publicKey: pair.publicKey,
  })),
});

/** 测试清单 */
export const createManifest = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  apiVersion: 2,
  id: 'example.plugin',
  name: '示例插件',
  version: '1.0.0',
  description: 'demo',
  author: 'tester',
  hooks: ['beforeCreate'],
  permissions: ['log'],
  config: [],
  main: 'main.js',
  commands: [],
  ...overrides,
});

/**
 * 写入插件目录
 * @param root 目标目录
 * @param manifest 清单
 * @param source 脚本源码
 * @returns 插件目录
 */
export const writePluginDirectory = async (
  root: string,
  manifest: Record<string, unknown>,
  source = 'yuna.registerHook("beforeCreate", () => null);',
): Promise<string> => {
  await fsp.mkdir(root, { recursive: true });
  await fsp.writeFile(
    path.join(root, 'plugin.json'),
    JSON.stringify(manifest),
    'utf8',
  );
  if (manifest.main) {
    await fsp.writeFile(path.join(root, String(manifest.main)), source, 'utf8');
  }
  return root;
};

/**
 * 为插件目录签名
 * @param directory 插件目录
 * @param manifest 清单
 * @param pair 密钥对
 */
export const signPluginDirectory = async (
  directory: string,
  manifest: { id: string; version: string },
  pair: TestKeyPair,
): Promise<void> => {
  const digest = await computePackageDigest(directory, {
    exclude: [PLUGIN_SIGNATURE_FILE],
  });
  const payload = buildPluginSignaturePayload({
    keyId: pair.keyId,
    id: manifest.id,
    version: manifest.version,
    digest,
  });
  const signature = sign(
    null,
    Buffer.from(payload),
    pair.privateKey,
  ).toString('base64');
  await fsp.writeFile(
    path.join(directory, PLUGIN_SIGNATURE_FILE),
    JSON.stringify({
      version: 1,
      algorithm: 'ed25519',
      keyId: pair.keyId,
      signature,
    }),
    'utf8',
  );
};

/**
 * 打包插件目录为 zip
 * @param directory 插件目录
 * @param zipPath 输出 zip 路径
 */
export const zipPluginDirectory = async (
  directory: string,
  zipPath: string,
): Promise<void> => {
  const zip = new JSZip();
  const walk = async (current: string, prefix: string): Promise<void> => {
    const entries = await fsp.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(child, name);
        continue;
      }
      zip.file(name, await fsp.readFile(child));
    }
  };
  await walk(directory, '');
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  await fsp.writeFile(zipPath, buffer);
};

/**
 * 创建临时目录
 * @param prefix 前缀
 * @returns 目录路径
 */
export const createTempDir = (prefix: string): Promise<string> =>
  fsp.mkdtemp(path.join(process.env.TEMP || '/tmp', `yuna-${prefix}-`));

/** 已签名插件 zip 夹具 */
export interface SignedPluginZip {
  /** 插件目录 */
  directory: string;
  /** zip 文件路径 */
  zipPath: string;
  /** zip 内容 */
  buffer: Buffer;
  /** 插件清单 */
  manifest: Record<string, unknown>;
}

/**
 * 创建已签名插件 zip
 * @param root 临时根目录
 * @param id 插件标识
 * @param pair 测试密钥对
 * @param overrides 清单覆盖字段
 * @returns zip 夹具
 */
export const createSignedPluginZip = async (
  root: string,
  id: string,
  pair: TestKeyPair,
  overrides: Record<string, unknown> = {},
): Promise<SignedPluginZip> => {
  const manifest = createManifest({ id, name: id, ...overrides });
  const directory = await writePluginDirectory(
    path.join(root, `src-${id}`),
    manifest,
  );
  await signPluginDirectory(
    directory,
    { id: String(manifest.id), version: String(manifest.version) },
    pair,
  );
  const zipPath = path.join(root, `${id}.zip`);
  await zipPluginDirectory(directory, zipPath);
  return {
    directory,
    zipPath,
    buffer: await fsp.readFile(zipPath),
    manifest,
  };
};
