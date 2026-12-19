/**
 * 本地 LLM 模块解析与启动前校验。
 *
 * 解析器只读取文件并校验清单、签名、宿主兼容性与文件哈希，不启动进程，也不触发下载。
 * 模块根目录以 realpath 结果为准；清单内的相对路径逐段检查符号链接，并再次做真实路径包含校验。
 */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Stats } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import {
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_MODULE_MANIFEST_FILE_NAME,
  LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME,
  LOCAL_LLM_PLATFORMS,
  LOCAL_LLM_PROTOCOL_VERSION,
  createLocalLlmFault,
  type LocalLlmArch,
  type LocalLlmDiagnosticDetail,
  type LocalLlmFaultCode,
  type LocalLlmHostProfile,
  type LocalLlmModuleSelection,
  type LocalLlmPlatform,
  type LocalLlmResult,
  type ResolvedLocalLlmModule,
} from '../../../shared/localLlm/contracts';
import {
  parseLocalLlmModuleManifest,
  validateLocalLlmModuleForHost,
} from '../../../shared/localLlm/validation';
import {
  verifyLocalLlmManifestSignature,
  type LocalLlmTrustedPublicKeys,
} from './moduleSignature';

// 清单文件允许的最大字节数
const MANIFEST_MAX_BYTES = 1024 * 1024;

// 签名文件允许的最大字节数
const SIGNATURE_MAX_BYTES = 16 * 1024;

// 模块选择路径允许的最大字符数
const SELECTION_PATH_MAX_LENGTH = 32767;

// 解析模块所需的输入
export interface ResolveLocalLlmModuleInput {
  // 用户选择的模块来源
  selection: LocalLlmModuleSelection;
  // 宿主注入的可信签名公钥表
  trustedPublicKeys: LocalLlmTrustedPublicKeys;
  // 宿主平台与协议信息；缺省时使用当前进程的宿主信息
  host?: LocalLlmHostProfile;
}

// 判断运行时值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 构造带安全诊断详情的失败结果
function failure<T>(
  code: LocalLlmFaultCode,
  detail: LocalLlmDiagnosticDetail | null = null,
): LocalLlmResult<T> {
  return { ok: false, fault: createLocalLlmFault({ code, detail }) };
}

// 读取底层异常附带的错误码，避免把错误文本放进结果
function getNodeErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

// 判断底层异常是否表示路径不存在
function isMissingError(error: unknown): boolean {
  const code = getNodeErrorCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

// 校验用户选择对象的种类与宿主机绝对路径
function parseSelection(
  value: unknown,
): LocalLlmResult<LocalLlmModuleSelection> {
  if (!isRecord(value)) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      reason: 'selection_not_object',
    });
  }
  const { kind, path: selectedPath } = value;
  if (kind !== 'folder' && kind !== 'file' && kind !== 'manifest') {
    return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      reason: 'selection_kind_invalid',
    });
  }
  if (
    typeof selectedPath !== 'string' ||
    selectedPath.length === 0 ||
    selectedPath.length > SELECTION_PATH_MAX_LENGTH ||
    selectedPath.includes('\0') ||
    !path.isAbsolute(selectedPath)
  ) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      reason: 'selection_path_invalid',
    });
  }
  // 选择路径来自宿主机，拒绝包含点段的路径以排除目录穿越写法
  const rawSegments = selectedPath.split(/[\\/]+/);
  if (rawSegments.some((segment) => segment === '.' || segment === '..')) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      reason: 'selection_path_has_dot_segment',
    });
  }
  return { ok: true, value: { kind, path: selectedPath } };
}

// 把平台字符串转换为契约允许的平台类型
function toLocalLlmPlatform(value: unknown): LocalLlmPlatform | null {
  return typeof value === 'string' &&
    (LOCAL_LLM_PLATFORMS as readonly string[]).includes(value)
    ? (value as LocalLlmPlatform)
    : null;
}

// 把架构字符串转换为契约允许的架构类型
function toLocalLlmArch(value: unknown): LocalLlmArch | null {
  return typeof value === 'string' &&
    (LOCAL_LLM_ARCHS as readonly string[]).includes(value)
    ? (value as LocalLlmArch)
    : null;
}

// 读取当前进程默认的宿主平台、架构与协议版本
function resolveDefaultHostProfile(): LocalLlmResult<LocalLlmHostProfile> {
  const platform = toLocalLlmPlatform(process.platform);
  if (platform === null) {
    return failure(LOCAL_LLM_FAULT_CODES.platformUnsupported, {
      host_platform: process.platform,
    });
  }
  const arch = toLocalLlmArch(process.arch);
  if (arch === null) {
    return failure(LOCAL_LLM_FAULT_CODES.archUnsupported, {
      host_arch: process.arch,
    });
  }
  return {
    ok: true,
    value: { protocolVersion: LOCAL_LLM_PROTOCOL_VERSION, platform, arch },
  };
}

// 校验调用方注入的宿主信息
function validateHostProfile(
  value: unknown,
): LocalLlmResult<LocalLlmHostProfile> {
  if (!isRecord(value)) {
    return failure(LOCAL_LLM_FAULT_CODES.protocolIncompatible, {
      reason: 'host_profile_invalid',
    });
  }
  const platform = toLocalLlmPlatform(value.platform);
  if (platform === null) {
    return failure(LOCAL_LLM_FAULT_CODES.platformUnsupported, {
      host_platform: 'unknown',
    });
  }
  const arch = toLocalLlmArch(value.arch);
  if (arch === null) {
    return failure(LOCAL_LLM_FAULT_CODES.archUnsupported, {
      host_arch: 'unknown',
    });
  }
  const protocolVersion = value.protocolVersion;
  if (
    typeof protocolVersion !== 'number' ||
    !Number.isInteger(protocolVersion) ||
    protocolVersion < 1
  ) {
    return failure(LOCAL_LLM_FAULT_CODES.protocolIncompatible, {
      reason: 'host_protocol_invalid',
    });
  }
  return { ok: true, value: { protocolVersion, platform, arch } };
}

// 在宿主机语义下比较两个绝对路径是否相同
function isSameHostPath(left: string, right: string): boolean {
  const normalize = (value: string): string => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

// 判断真实路径是否位于模块根目录内部
function isPathInsideRoot(childPath: string, rootPath: string): boolean {
  const relative = path.relative(rootPath, childPath);
  if (
    relative.length === 0 ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return false;
  }
  return true;
}

// 计算文件的流式 sha256，避免把大文件整体读入内存
function hashFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => {
      hash.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => {
      resolve(hash.digest('hex'));
    });
  });
}

// 定位模块内的相对文件：逐段拒绝符号链接，并确认真实路径仍在根目录内
async function resolveContainedRelativeFile(input: {
  rootReal: string;
  relativePath: string;
  missingCode: LocalLlmFaultCode;
}): Promise<LocalLlmResult<string>> {
  const { rootReal, relativePath, missingCode } = input;
  const segments = relativePath.split('/');
  let currentPath = rootReal;
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    currentPath = path.join(currentPath, segment);
    let stats: Stats;
    try {
      stats = await lstat(currentPath);
    } catch (error) {
      if (isMissingError(error)) {
        return failure(missingCode, { path: relativePath });
      }
      return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
        path: relativePath,
      });
    }
    if (stats.isSymbolicLink()) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected, {
        path: relativePath,
        segment,
      });
    }
    const isLastSegment = index === segments.length - 1;
    if (isLastSegment ? !stats.isFile() : !stats.isDirectory()) {
      return failure(missingCode, { path: relativePath });
    }
  }
  try {
    const realPath = await realpath(currentPath);
    if (!isPathInsideRoot(realPath, rootReal)) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleManifestPathUnsafe, {
        path: relativePath,
      });
    }
    return { ok: true, value: realPath };
  } catch (error) {
    if (isMissingError(error)) {
      return failure(missingCode, { path: relativePath });
    }
    return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
      path: relativePath,
    });
  }
}

// 读取指定文件内容并把底层错误映射为稳定故障码
async function readValidatedFileBytes(input: {
  filePath: string;
  relativePath: string;
  missingCode: LocalLlmFaultCode;
}): Promise<LocalLlmResult<Buffer>> {
  const { filePath, relativePath, missingCode } = input;
  try {
    return { ok: true, value: await readFile(filePath) };
  } catch (error) {
    if (isMissingError(error)) {
      return failure(missingCode, { path: relativePath });
    }
    return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
      path: relativePath,
    });
  }
}

// 从入口文件所在目录向上查找最近的清单文件目录
async function findContainingManifestDirectory(
  startDir: string,
): Promise<LocalLlmResult<string>> {
  let currentDirectory = path.resolve(startDir);
  for (;;) {
    const manifestCandidate = path.join(
      currentDirectory,
      LOCAL_LLM_MODULE_MANIFEST_FILE_NAME,
    );
    try {
      const candidateStats = await lstat(manifestCandidate);
      if (candidateStats.isSymbolicLink()) {
        return failure(LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected, {
          reason: 'manifest_symlink',
        });
      }
      if (candidateStats.isFile()) {
        return { ok: true, value: currentDirectory };
      }
    } catch (error) {
      if (!isMissingError(error)) {
        return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
          reason: 'manifest_lookup_failed',
        });
      }
    }
    const parentDirectory = path.dirname(currentDirectory);
    if (parentDirectory === currentDirectory) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleNotFound, {
        missing: 'manifest',
      });
    }
    currentDirectory = parentDirectory;
  }
}

// 校验选择项并定位模块根目录、清单文件与签名文件
async function resolveModuleLayout(input: {
  selection: LocalLlmModuleSelection;
}): Promise<
  LocalLlmResult<{
    rootReal: string;
    manifestRelativePath: string;
    selectedFileReal: string | null;
  }>
> {
  const { selection } = input;
  let selectionStats;
  try {
    selectionStats = await lstat(selection.path);
  } catch (error) {
    if (isMissingError(error)) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleNotFound, {
        selection_kind: selection.kind,
      });
    }
    return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
      selection_kind: selection.kind,
    });
  }
  if (selectionStats.isSymbolicLink()) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected, {
      reason: 'selection_symlink',
    });
  }
  if (selection.kind === 'folder') {
    if (!selectionStats.isDirectory()) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
        reason: 'selection_not_directory',
      });
    }
  } else if (!selectionStats.isFile()) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      reason: 'selection_not_file',
    });
  }
  const selectedBaseName = path.basename(selection.path);
  let rootCandidate = selection.path;
  let manifestRelativePath = LOCAL_LLM_MODULE_MANIFEST_FILE_NAME;
  let isFileEntrySelection = false;
  if (selection.kind === 'folder') {
    rootCandidate = selection.path;
  } else if (
    selection.kind === 'manifest' ||
    selectedBaseName === LOCAL_LLM_MODULE_MANIFEST_FILE_NAME
  ) {
    rootCandidate = path.dirname(selection.path);
    manifestRelativePath = selectedBaseName;
  } else {
    // 可执行文件从所在目录向上查找最近的清单目录，入口与清单同目录时直接命中
    const manifestDirectory = await findContainingManifestDirectory(
      path.dirname(selection.path),
    );
    if (!manifestDirectory.ok) {
      return manifestDirectory;
    }
    rootCandidate = manifestDirectory.value;
    isFileEntrySelection = true;
  }
  // 文件夹选择已检查过根路径，其余来源还需检查所在目录本身
  let rootStats: Stats = selectionStats;
  if (selection.kind !== 'folder') {
    try {
      rootStats = await lstat(rootCandidate);
    } catch (error) {
      if (isMissingError(error)) {
        return failure(LOCAL_LLM_FAULT_CODES.moduleNotFound, {
          reason: 'module_root_missing',
        });
      }
      return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
        reason: 'module_root_unreadable',
      });
    }
    if (rootStats.isSymbolicLink()) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected, {
        reason: 'module_root_symlink',
      });
    }
    if (!rootStats.isDirectory()) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
        reason: 'module_root_not_directory',
      });
    }
  }
  let rootReal: string;
  try {
    rootReal = await realpath(rootCandidate);
  } catch (error) {
    if (isMissingError(error)) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleNotFound, {
        reason: 'module_root_missing',
      });
    }
    return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
      reason: 'module_root_unreadable',
    });
  }
  // 文件来源分两种：清单 JSON 直接作为清单，其余文件必须指向清单声明的入口
  let selectedFileReal: string | null = null;
  if (isFileEntrySelection) {
    try {
      selectedFileReal = await realpath(selection.path);
    } catch (error) {
      if (isMissingError(error)) {
        return failure(LOCAL_LLM_FAULT_CODES.moduleNotFound, {
          reason: 'selected_file_missing',
        });
      }
      return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
        reason: 'selected_file_unreadable',
      });
    }
    if (!isPathInsideRoot(selectedFileReal, rootReal)) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleManifestPathUnsafe, {
        reason: 'selected_file_outside_root',
      });
    }
  }
  return {
    ok: true,
    value: { rootReal, manifestRelativePath, selectedFileReal },
  };
}

// 在指定模块布局下执行签名、清单、宿主与文件哈希的完整校验
async function resolveVerifiedModule(input: {
  selection: LocalLlmModuleSelection;
  trustedPublicKeys: LocalLlmTrustedPublicKeys;
  host: LocalLlmHostProfile;
}): Promise<LocalLlmResult<ResolvedLocalLlmModule>> {
  const { selection, trustedPublicKeys, host } = input;
  const layout = await resolveModuleLayout({ selection });
  if (!layout.ok) {
    return layout;
  }
  const { rootReal, manifestRelativePath, selectedFileReal } = layout.value;

  // 定位并读取清单文件
  const manifestLocation = await resolveContainedRelativeFile({
    rootReal,
    relativePath: manifestRelativePath,
    missingCode: LOCAL_LLM_FAULT_CODES.moduleNotFound,
  });
  if (!manifestLocation.ok) {
    return manifestLocation;
  }
  const manifestRead = await readValidatedFileBytes({
    filePath: manifestLocation.value,
    relativePath: manifestRelativePath,
    missingCode: LOCAL_LLM_FAULT_CODES.moduleNotFound,
  });
  if (!manifestRead.ok) {
    return manifestRead;
  }
  const manifestBytes = manifestRead.value;
  if (manifestBytes.byteLength > MANIFEST_MAX_BYTES) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestInvalid, {
      reason: 'manifest_too_large',
    });
  }

  // 定位并读取分离签名文件
  const signatureLocation = await resolveContainedRelativeFile({
    rootReal,
    relativePath: LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME,
    missingCode: LOCAL_LLM_FAULT_CODES.moduleManifestSignatureMissing,
  });
  if (!signatureLocation.ok) {
    return signatureLocation;
  }
  const signatureRead = await readValidatedFileBytes({
    filePath: signatureLocation.value,
    relativePath: LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME,
    missingCode: LOCAL_LLM_FAULT_CODES.moduleManifestSignatureMissing,
  });
  if (!signatureRead.ok) {
    return signatureRead;
  }
  const signatureBytes = signatureRead.value;
  if (signatureBytes.byteLength > SIGNATURE_MAX_BYTES) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid, {
      reason: 'signature_too_large',
    });
  }
  let signatureText: string;
  try {
    signatureText = new TextDecoder('utf-8', { fatal: true }).decode(
      signatureBytes,
    );
  } catch {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid, {
      reason: 'signature_not_utf8',
    });
  }
  const signatureCheck = verifyLocalLlmManifestSignature({
    manifestBytes,
    signatureText,
    trustedPublicKeys,
  });
  if (!signatureCheck.ok) {
    return signatureCheck;
  }

  // 解析清单文本并校验结构、入口归属与文件路径唯一性
  let manifestText: string;
  try {
    manifestText = new TextDecoder('utf-8', { fatal: true }).decode(
      manifestBytes,
    );
  } catch {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestInvalid, {
      reason: 'manifest_not_utf8',
    });
  }
  if (manifestText.startsWith('\uFEFF')) {
    manifestText = manifestText.slice(1);
  }
  const parsedManifest = parseLocalLlmModuleManifest(manifestText);
  if (!parsedManifest.ok) {
    return parsedManifest;
  }
  const hostCheck = validateLocalLlmModuleForHost({
    manifest: parsedManifest.value,
    host,
  });
  if (!hostCheck.ok) {
    return hostCheck;
  }
  const manifest = hostCheck.value;

  // 逐个校验清单声明的文件是否存在、未经过符号链接且哈希一致
  let entrypointReal: string | null = null;
  for (const file of manifest.files) {
    const fileLocation = await resolveContainedRelativeFile({
      rootReal,
      relativePath: file.path,
      missingCode: LOCAL_LLM_FAULT_CODES.moduleFileMissing,
    });
    if (!fileLocation.ok) {
      return fileLocation;
    }
    let actualSha256: string;
    try {
      actualSha256 = await hashFileSha256(fileLocation.value);
    } catch (error) {
      if (isMissingError(error)) {
        return failure(LOCAL_LLM_FAULT_CODES.moduleFileMissing, {
          path: file.path,
        });
      }
      return failure(LOCAL_LLM_FAULT_CODES.moduleUnreadable, {
        path: file.path,
      });
    }
    if (actualSha256 !== file.sha256) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleFileHashMismatch, {
        path: file.path,
      });
    }
    if (file.path === manifest.entrypoint) {
      entrypointReal = fileLocation.value;
    }
  }
  if (entrypointReal === null) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestEntrypointMissing, {
      field: 'entrypoint',
    });
  }
  // 用户直接选择文件时，所选文件必须是清单声明的入口
  if (
    selectedFileReal !== null &&
    !isSameHostPath(selectedFileReal, entrypointReal)
  ) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      reason: 'entrypoint_mismatch',
    });
  }
  const manifestSha256 = createHash('sha256')
    .update(manifestBytes)
    .digest('hex');
  return {
    ok: true,
    value: {
      selection: { kind: selection.kind, path: selection.path },
      moduleRoot: rootReal,
      manifestPath: manifestLocation.value,
      manifestSha256,
      manifest,
      entrypointPath: entrypointReal,
      keyId: signatureCheck.value.keyId,
    },
  };
}

// 解析并校验本地 LLM 模块，任何失败都在返回结果中给出稳定故障码
export async function resolveLocalLlmModule(
  input: ResolveLocalLlmModuleInput,
): Promise<LocalLlmResult<ResolvedLocalLlmModule>> {
  try {
    if (!isRecord(input)) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
        reason: 'input_invalid',
      });
    }
    const parsedSelection = parseSelection(input.selection);
    if (!parsedSelection.ok) {
      return parsedSelection;
    }
    if (!isRecord(input.trustedPublicKeys)) {
      return failure(LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted, {
        reason: 'trusted_keys_invalid',
      });
    }
    const hostResult =
      input.host === undefined
        ? resolveDefaultHostProfile()
        : validateHostProfile(input.host);
    if (!hostResult.ok) {
      return hostResult;
    }
    return await resolveVerifiedModule({
      selection: parsedSelection.value,
      trustedPublicKeys: input.trustedPublicKeys,
      host: hostResult.value,
    });
  } catch {
    return failure(LOCAL_LLM_FAULT_CODES.internalError, {
      reason: 'unexpected_resolver_error',
    });
  }
}
