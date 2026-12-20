/**
 * Super Agent 外部模块解析与启动前校验。
 *
 * 支持选择模块文件夹；严格校验清单、Ed25519 签名、宿主兼容性、符号链接边界
 * 以及清单中所有文件的 sha256，不启动进程。
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import {
  SUPER_AGENT_MODULE_MANIFEST_FILE,
  SUPER_AGENT_MODULE_SIGNATURE_FILE,
  createSuperAgentFault,
  type ResolvedSuperAgentModule,
  type SuperAgentFaultCode,
  type SuperAgentModuleSelection,
  type SuperAgentResult,
} from '../../../shared/superAgent/contracts';
import {
  parseSuperAgentModuleManifest,
  validateSuperAgentModuleForHost,
} from '../../../shared/superAgent/validation';
import {
  verifySuperAgentManifestSignature,
  type SuperAgentTrustedPublicKeys,
} from './moduleSignature';

// 清单最大字节数
const MANIFEST_MAX_BYTES = 1024 * 1024;

// 签名最大字节数
const SIGNATURE_MAX_BYTES = 16 * 1024;

// 解析器输入
export interface ResolveSuperAgentModuleInput {
  selection: SuperAgentModuleSelection;
  trustedPublicKeys: SuperAgentTrustedPublicKeys;
  host?: { platform: string; arch: string; protocolVersion?: number };
}

// 构造失败结果
function failure<T>(
  code: SuperAgentFaultCode,
  detail: Record<string, string | number> | null = null,
): SuperAgentResult<T> {
  return { ok: false, fault: createSuperAgentFault({ code, detail }) };
}

// 解析用户选择；只接受文件夹
function parseSelection(value: unknown): SuperAgentResult<SuperAgentModuleSelection> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return failure('module_selection_invalid', { reason: 'selection_not_object' });
  }
  const record = value as Record<string, unknown>;
  if (
    record.kind !== 'folder' ||
    typeof record.path !== 'string' ||
    record.path.length === 0 ||
    record.path.length > 32767 ||
    record.path.includes('\0') ||
    !path.isAbsolute(record.path) ||
    record.path.split(/[\\/]+/).some((segment) => segment === '.' || segment === '..')
  ) {
    return failure('module_selection_invalid', { reason: 'selection_path_invalid' });
  }
  return { ok: true, value: { kind: 'folder', path: record.path } };
}

// 判断子路径是否位于根目录内
function isInsideRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative.length > 0 && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// 计算文件 sha256
function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

// 校验相对路径没有符号链接并返回真实文件路径
async function resolveSafeFile(root: string, relativePath: string): Promise<string | null> {
  const parts = relativePath.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..')) {
    return null;
  }
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    let stat;
    try {
      stat = await lstat(current);
    } catch {
      return null;
    }
    if (stat.isSymbolicLink()) {
      return null;
    }
  }
  if (!isInsideRoot(root, current)) {
    return null;
  }
  return current;
}

// 解析并校验一个文件夹模块
export async function resolveSuperAgentModule(
  input: ResolveSuperAgentModuleInput,
): Promise<SuperAgentResult<ResolvedSuperAgentModule>> {
  const parsedSelection = parseSelection(input.selection);
  if (!parsedSelection.ok) {
    return parsedSelection;
  }
  const selection = parsedSelection.value;
  let root: string;
  try {
    root = await realpath(selection.path);
  } catch {
    return failure('module_not_found', { reason: 'folder_missing' });
  }
  try {
    if (!(await lstat(root)).isDirectory()) {
      return failure('module_selection_invalid', { reason: 'not_directory' });
    }
  } catch {
    return failure('module_not_found', { reason: 'folder_missing' });
  }
  const manifestPath = path.join(root, SUPER_AGENT_MODULE_MANIFEST_FILE);
  let manifestBytes: Buffer;
  try {
    const stat = await lstat(manifestPath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MANIFEST_MAX_BYTES) {
      return failure('module_manifest_unreadable', { reason: 'manifest_file_invalid' });
    }
    manifestBytes = await readFile(manifestPath);
  } catch {
    return failure('module_manifest_unreadable', { reason: 'manifest_missing' });
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(manifestBytes.toString('utf8'));
  } catch {
    return failure('module_manifest_invalid', { reason: 'manifest_json_invalid' });
  }
  const parsedManifest = parseSuperAgentModuleManifest(manifestRaw);
  if (!parsedManifest.ok) {
    return parsedManifest;
  }
  const manifest = parsedManifest.value;
  const hostCheck = validateSuperAgentModuleForHost({
    manifest,
    platform: input.host?.platform ?? process.platform,
    arch: input.host?.arch ?? process.arch,
    protocolVersion: input.host?.protocolVersion,
  });
  if (!hostCheck.ok) {
    return hostCheck;
  }
  let signatureText: string;
  try {
    const signaturePath = path.join(root, SUPER_AGENT_MODULE_SIGNATURE_FILE);
    const stat = await lstat(signaturePath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > SIGNATURE_MAX_BYTES) {
      return failure('module_manifest_signature_invalid', { reason: 'signature_file_invalid' });
    }
    signatureText = await readFile(signaturePath, 'utf8');
  } catch {
    return failure('module_manifest_signature_invalid', { reason: 'signature_missing' });
  }
  const verified = verifySuperAgentManifestSignature({
    manifestBytes,
    signatureText,
    trustedPublicKeys: input.trustedPublicKeys,
  });
  if (!verified.ok) {
    return verified;
  }
  let entrypointPath = '';
  for (const file of manifest.files) {
    const resolvedFile = await resolveSafeFile(root, file.path);
    if (!resolvedFile) {
      return failure('module_file_missing', { file: file.path });
    }
    try {
      const stat = await lstat(resolvedFile);
      if (!stat.isFile()) {
        return failure('module_file_invalid', { file: file.path });
      }
      const digest = await hashFile(resolvedFile);
      if (digest !== file.sha256) {
        return failure('module_file_hash_mismatch', { file: file.path });
      }
    } catch {
      return failure('module_file_missing', { file: file.path });
    }
    if (file.path === manifest.entrypoint) {
      entrypointPath = resolvedFile;
    }
  }
  if (!entrypointPath) {
    return failure('module_file_invalid', { file: manifest.entrypoint });
  }
  return {
    ok: true,
    value: {
      selection,
      moduleRoot: root,
      manifestPath,
      manifestSha256: createHash('sha256').update(manifestBytes).digest('hex'),
      manifest,
      entrypointPath,
      keyId: verified.value.keyId,
    },
  };
}
