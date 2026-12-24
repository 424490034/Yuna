/**
 * 本地 LLM 模块解析测试使用的临时目录夹具与测试专用 Ed25519 密钥。
 */

import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_MODULE_KIND,
  LOCAL_LLM_MODULE_MANIFEST_FILE_NAME,
  LOCAL_LLM_MODULE_SCHEMA_VERSION,
  LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME,
  LOCAL_LLM_PLATFORMS,
  LOCAL_LLM_PROTOCOL_VERSION,
  type LocalLlmArch,
  type LocalLlmHostProfile,
  type LocalLlmHostProtocol,
  type LocalLlmModuleFile,
  type LocalLlmModuleManifest,
  type LocalLlmPlatform,
} from '../../../../../shared/localLlm/contracts';

// 测试模块的默认入口相对路径
export const TEST_ENTRYPOINT = 'bin/engine.exe';

// 测试模块的默认入口内容
export const TEST_ENTRY_BYTES = Buffer.from(
  'test-local-llm-engine-binary',
  'utf8',
);

// 测试专用的 Ed25519 密钥
export interface TestModuleKey {
  // 公钥标识
  keyId: string;
  // 测试私钥，仅用于生成签名
  privateKey: KeyObject;
  // SPKI PEM 公钥
  publicKeyPem: string;
  // SPKI DER 公钥的 base64 文本
  publicKeyBase64: string;
}

// 创建一组测试专用 Ed25519 密钥
export function createTestModuleKey(keyId = 'test-key'): TestModuleKey {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  return {
    keyId,
    privateKey,
    publicKeyPem: typeof pem === 'string' ? pem : pem.toString('utf8'),
    publicKeyBase64: der.toString('base64'),
  };
}

// 计算字节或文本的 sha256 十六进制摘要
export function sha256Hex(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

// 获取当前测试进程的契约宿主信息
export function getTestHostProfile(): LocalLlmHostProfile {
  const platform = (LOCAL_LLM_PLATFORMS as readonly string[]).includes(
    process.platform,
  )
    ? (process.platform as LocalLlmPlatform)
    : 'win32';
  const arch = (LOCAL_LLM_ARCHS as readonly string[]).includes(process.arch)
    ? (process.arch as LocalLlmArch)
    : 'x64';
  return { protocolVersion: LOCAL_LLM_PROTOCOL_VERSION, platform, arch };
}

// 测试清单允许覆盖的字段
export interface TestManifestOverrides {
  // 模块 ID
  moduleId?: string;
  // 模块版本
  moduleVersion?: string;
  // 协议兼容范围
  hostProtocol?: LocalLlmHostProtocol;
  // 目标平台
  platform?: LocalLlmPlatform;
  // 目标架构
  arch?: LocalLlmArch;
  // 入口相对路径
  entrypoint?: string;
  // 文件清单
  files?: LocalLlmModuleFile[];
}

// 创建测试模块所需的输入
export interface CreateTestModuleInput {
  // 模块根目录
  root: string;
  // 用于签名与公钥注入的测试密钥
  key: TestModuleKey;
  // 清单字段覆盖
  manifestOverrides?: TestManifestOverrides;
  // 对完整清单对象做任意改写，用于构造非法清单
  mutateManifest?: (manifest: LocalLlmModuleManifest) => unknown;
  // 额外写入的文件，键为相对路径
  extraFiles?: Record<string, string | Uint8Array>;
  // 是否写入签名文件，默认写入
  writeSignature?: boolean;
  // 直接覆写签名文件内容
  signatureOverride?: unknown;
  // 替代的签名私钥
  signingKey?: KeyObject;
}

// 创建测试模块后的产物描述
export interface CreatedTestModule {
  // 模块根目录
  root: string;
  // 实际写入的清单对象
  manifest: unknown;
  // 清单原始字节
  manifestBytes: Buffer;
  // 清单文本
  manifestText: string;
  // 清单文件绝对路径
  manifestPath: string;
  // 签名文件绝对路径
  signaturePath: string;
  // 入口文件绝对路径
  entrypointPath: string;
  // 入口文件内容
  entryBytes: Buffer;
  // 测试密钥
  key: TestModuleKey;
}

// 在临时目录中创建一个签名测试模块
export async function createTestModule(
  input: CreateTestModuleInput,
): Promise<CreatedTestModule> {
  const root = input.root;
  const host = getTestHostProfile();
  const entryBytes = Buffer.from(TEST_ENTRY_BYTES);
  const files = input.manifestOverrides?.files ?? [
    { path: TEST_ENTRYPOINT, sha256: sha256Hex(entryBytes) },
  ];
  const baseManifest: LocalLlmModuleManifest = {
    kind: LOCAL_LLM_MODULE_KIND,
    schemaVersion: LOCAL_LLM_MODULE_SCHEMA_VERSION,
    moduleId: 'test.local-llm',
    moduleVersion: '1.0.0',
    hostProtocol: {
      min: LOCAL_LLM_PROTOCOL_VERSION,
      max: LOCAL_LLM_PROTOCOL_VERSION,
    },
    platform: host.platform,
    arch: host.arch,
    entrypoint: TEST_ENTRYPOINT,
    files,
    dataLayout: { modelsDir: 'models', logsDir: 'logs' },
  };
  const mergedManifest: LocalLlmModuleManifest = {
    ...baseManifest,
    ...input.manifestOverrides,
  };
  const manifest: unknown = input.mutateManifest
    ? input.mutateManifest(mergedManifest)
    : mergedManifest;
  const entrypointPath = path.join(root, ...TEST_ENTRYPOINT.split('/'));
  await mkdir(path.dirname(entrypointPath), { recursive: true });
  await writeFile(entrypointPath, entryBytes);
  for (const [relativePath, content] of Object.entries(
    input.extraFiles ?? {},
  )) {
    const targetPath = path.join(root, ...relativePath.split('/'));
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, content);
  }
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestBytes = Buffer.from(manifestText, 'utf8');
  const manifestPath = path.join(root, LOCAL_LLM_MODULE_MANIFEST_FILE_NAME);
  await writeFile(manifestPath, manifestBytes);
  const signaturePath = path.join(root, LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME);
  if (input.writeSignature !== false) {
    const signatureContent =
      input.signatureOverride !== undefined
        ? input.signatureOverride
        : {
            algorithm: 'ed25519',
            keyId: input.key.keyId,
            signature: sign(
              null,
              manifestBytes,
              input.signingKey ?? input.key.privateKey,
            ).toString('base64'),
          };
    await writeFile(signaturePath, JSON.stringify(signatureContent), 'utf8');
  }
  return {
    root,
    manifest,
    manifestBytes,
    manifestText,
    manifestPath,
    signaturePath,
    entrypointPath,
    entryBytes,
    key: input.key,
  };
}

// 尝试创建符号链接或目录联接，返回环境是否支持
export async function tryCreateSymlink(
  target: string,
  linkPath: string,
  type: 'file' | 'dir' | 'junction',
): Promise<boolean> {
  try {
    await symlink(target, linkPath, type);
    return true;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : null;
    if (
      code === 'EPERM' ||
      code === 'EACCES' ||
      code === 'ENOSYS' ||
      code === 'EINVAL'
    ) {
      return false;
    }
    throw error;
  }
}
