/**
 * 增值模块发版纯逻辑：
 * 模块清单解析与校验、zip 资产命名与打包文件范围规划。
 * 模块目录来自独立 Rust 仓库，随发版构建、签名后打 zip 上传到 GitHub Release。
 */

/** 增值模块清单类型标识（超集与本地 LLM 两种） */
export type RustModuleKind = 'yuna-super-agent-module' | 'yuna-local-llm-module';

/** 增值模块清单文件条目 */
export interface RustModuleManifestFile {
  /** 模块内安全相对路径（正斜杠） */
  path: string;
  /** 文件原始字节的 SHA-256 十六进制摘要 */
  sha256: string;
}

/** 增值模块清单（与宿主契约同构的最小字段集） */
export interface RustModuleManifest {
  /** 清单类型标识 */
  kind: RustModuleKind;
  /** 清单 schema 版本 */
  schemaVersion: number;
  /** 模块唯一标识，例如 dev.yuna.super-agent */
  moduleId: string;
  /** 模块语义化版本 */
  moduleVersion: string;
  /** 目标平台 */
  platform: 'win32' | 'darwin' | 'linux';
  /** 目标架构 */
  arch: 'x64' | 'arm64';
  /** 入口文件相对路径，必须出现在 files 中 */
  entrypoint: string;
  /** 签名覆盖的文件清单 */
  files: RustModuleManifestFile[];
}

/** 模块唯一标识格式 */
const MODULE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;

/** 语义化版本格式（与宿主契约一致的最小校验） */
const MODULE_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** 模块内相对路径格式：仅正斜杠、无绝对路径、无点段 */
const SAFE_RELATIVE_PATH_PATTERN =
  /^(?![A-Za-z]:)(?!\/)(?!.*\\)(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)(?!.*\/$).+$/;

/** SHA-256 十六进制摘要格式 */
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** 合法平台集合 */
const SUPPORTED_PLATFORMS: readonly RustModuleManifest['platform'][] = ['win32', 'darwin', 'linux'];

/** 合法架构集合 */
const SUPPORTED_ARCHS: readonly RustModuleManifest['arch'][] = ['x64', 'arm64'];

/** 将未知值收窄为对象记录 */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 校验清单类型标识是否受支持 */
function isRustModuleKind(value: unknown): value is RustModuleKind {
  return value === 'yuna-super-agent-module' || value === 'yuna-local-llm-module';
}

/**
 * 解析并校验模块清单 JSON。
 * 校验失败抛出包含原因的异常；调用方无需再做结构判断。
 */
export function parseRustModuleManifest(value: unknown): RustModuleManifest {
  const record = asRecord(value);
  if (!record) {
    throw new Error('模块清单不是 JSON 对象');
  }
  if (!isRustModuleKind(record.kind)) {
    throw new Error(`模块清单 kind 不受支持：${String(record.kind)}`);
  }
  if (record.schemaVersion !== 1) {
    throw new Error(`模块清单 schemaVersion 必须为 1，收到：${String(record.schemaVersion)}`);
  }
  const moduleId = record.moduleId;
  if (typeof moduleId !== 'string' || !MODULE_ID_PATTERN.test(moduleId)) {
    throw new Error(`模块清单 moduleId 非法：${String(moduleId)}`);
  }
  const moduleVersion = record.moduleVersion;
  if (typeof moduleVersion !== 'string' || !MODULE_VERSION_PATTERN.test(moduleVersion)) {
    throw new Error(`模块清单 moduleVersion 非法：${String(moduleVersion)}`);
  }
  const platform = record.platform;
  if (
    typeof platform !== 'string' ||
    !(SUPPORTED_PLATFORMS as readonly string[]).includes(platform)
  ) {
    throw new Error(`模块清单 platform 非法：${String(platform)}`);
  }
  const arch = record.arch;
  if (typeof arch !== 'string' || !(SUPPORTED_ARCHS as readonly string[]).includes(arch)) {
    throw new Error(`模块清单 arch 非法：${String(arch)}`);
  }
  const entrypoint = record.entrypoint;
  if (typeof entrypoint !== 'string' || !SAFE_RELATIVE_PATH_PATTERN.test(entrypoint)) {
    throw new Error(`模块清单 entrypoint 非法：${String(entrypoint)}`);
  }
  const rawFiles = record.files;
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    throw new Error('模块清单 files 不能为空');
  }
  const seenPaths = new Set<string>();
  const files: RustModuleManifestFile[] = [];
  for (const rawFile of rawFiles) {
    const fileRecord = asRecord(rawFile);
    if (!fileRecord) {
      throw new Error('模块清单 files 条目不是对象');
    }
    const filePath = fileRecord.path;
    if (typeof filePath !== 'string' || !SAFE_RELATIVE_PATH_PATTERN.test(filePath)) {
      throw new Error(`模块清单文件路径非法：${String(filePath)}`);
    }
    if (seenPaths.has(filePath)) {
      throw new Error(`模块清单文件路径重复：${filePath}`);
    }
    seenPaths.add(filePath);
    const sha256 = fileRecord.sha256;
    if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) {
      throw new Error(`模块清单文件哈希非法：${filePath}`);
    }
    files.push({ path: filePath, sha256 });
  }
  if (!seenPaths.has(entrypoint)) {
    throw new Error(`模块清单 entrypoint 不在 files 中：${entrypoint}`);
  }
  return {
    kind: record.kind,
    schemaVersion: 1,
    moduleId,
    moduleVersion,
    platform: platform as RustModuleManifest['platform'],
    arch: arch as RustModuleManifest['arch'],
    entrypoint,
    files,
  };
}

/** 模块清单的基础文件名（不含扩展名），由 kind 推导：yuna-<name>-module → <name>-module */
export function rustModuleManifestBaseName(kind: RustModuleKind): string {
  return kind.replace(/^yuna-/, '');
}

/** 从模块唯一标识推导 zip 名称 slug：dev.yuna.super-agent → yuna-super-agent */
export function deriveModuleSlug(moduleId: string): string {
  if (!MODULE_ID_PATTERN.test(moduleId)) {
    throw new Error(`模块唯一标识非法：${moduleId}`);
  }
  const withoutDev = moduleId.startsWith('dev.') ? moduleId.slice(4) : moduleId;
  return withoutDev.replace(/\./g, '-');
}

/** 增值模块 zip 资产名：yuna-super-agent-module-19.4.1-win32-x64.zip */
export function rustModuleZipName(input: {
  moduleId: string;
  moduleVersion: string;
  platform: string;
  arch: string;
}): string {
  const slug = deriveModuleSlug(input.moduleId);
  return `${slug}-module-${input.moduleVersion}-${input.platform}-${input.arch}.zip`;
}

/** 文件哈希计算能力（真实实现读文件算 sha256，测试注入替身） */
export type ModuleFileHashReader = (absolutePath: string) => string;

/** 模块完整性校验输入 */
export interface VerifyRustModuleInput {
  /** 已解析的模块清单 */
  manifest: RustModuleManifest;
  /** 模块根目录绝对路径 */
  moduleDir: string;
  /** 文件哈希读取实现 */
  readFileHash: ModuleFileHashReader;
}

/**
 * 校验模块目录与清单一致：清单声明的每个文件必须存在且哈希匹配。
 * 返回故障描述列表；空数组表示通过。
 */
export function verifyRustModuleFiles(input: VerifyRustModuleInput): string[] {
  const faults: string[] = [];
  for (const file of input.manifest.files) {
    const absolutePath = `${input.moduleDir}/${file.path}`;
    let actual: string;
    try {
      actual = input.readFileHash(absolutePath);
    } catch {
      faults.push(`模块文件缺失：${file.path}`);
      continue;
    }
    if (actual !== file.sha256) {
      faults.push(`模块文件哈希不匹配：${file.path}`);
    }
  }
  return faults;
}

/**
 * 规划 zip 打包文件范围：清单、分离签名与清单声明的全部文件。
 * 保证 zip 内容范围与签名清单一致，不夹带运行期数据。
 */
export function planRustModuleZipFiles(manifest: RustModuleManifest): string[] {
  const baseName = rustModuleManifestBaseName(manifest.kind);
  return [
    `${baseName}.json`,
    `${baseName}.sig.json`,
    ...manifest.files.map((file) => file.path),
  ];
}
