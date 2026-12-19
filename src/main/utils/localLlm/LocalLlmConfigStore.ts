/**
 * 本地 LLM 模块配置存储。
 *
 * 只持久化白名单字段：最后成功入口、Windows 后端选择与已下载版本信息。
 * 写入采用同目录临时文件加原子替换；损坏或不可读的配置按未配置处理，不向启动链抛出异常。
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_MODULE_ID_REGEX,
  LOCAL_LLM_MODULE_VERSION_REGEX,
  createLocalLlmFault,
  isLocalLlmSha256,
  type LocalLlmDiagnosticDetail,
  type LocalLlmFaultCode,
  type LocalLlmModuleSelection,
  type LocalLlmResult,
  type ResolvedLocalLlmModule,
} from '../../../shared/localLlm/contracts';
import { validateLocalLlmModuleManifest } from '../../../shared/localLlm/validation';

// 配置结构版本号
export const LOCAL_LLM_CONFIG_STORE_VERSION = 1;

// 可保存的 Windows 推理后端清单
export const LOCAL_LLM_CONFIG_BACKENDS = ['cpu', 'cuda'] as const;

// 可保存的 Windows 推理后端类型
export type LocalLlmConfigBackend = (typeof LOCAL_LLM_CONFIG_BACKENDS)[number];

// 默认的 Windows 推理后端
export const LOCAL_LLM_CONFIG_DEFAULT_BACKEND: LocalLlmConfigBackend = 'cpu';

// 最后成功模块的持久化记录
export interface LocalLlmStoredActiveModule {
  // 用户选择的模块来源
  selection: LocalLlmModuleSelection;
  // 模块根目录真实绝对路径
  moduleRoot: string;
  // 清单文件真实绝对路径
  manifestPath: string;
  // 入口文件真实绝对路径
  entrypointPath: string;
  // 清单原始字节的 sha256
  manifestSha256: string;
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 验签使用的可信公钥标识
  keyId: string;
}

// 已下载模块版本的持久化记录
export interface LocalLlmStoredDownloadedVersion {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 清单原始字节的 sha256
  manifestSha256: string;
  // 下载完成时间（ISO-8601 字符串）
  downloadedAt: string;
}

// 配置存储的完整数据结构
export interface LocalLlmConfigData {
  // 配置结构版本号
  version: typeof LOCAL_LLM_CONFIG_STORE_VERSION;
  // 最后成功模块；未配置时为 null
  activeModule: LocalLlmStoredActiveModule | null;
  // 用户选择的 Windows 推理后端
  backend: LocalLlmConfigBackend;
  // 已下载版本信息；从未下载时为 null
  downloadedVersion: LocalLlmStoredDownloadedVersion | null;
}

// 保存一个已通过解析器校验的模块所需的输入
export interface LocalLlmSaveActiveModuleInput {
  // 解析器返回的校验成功结果
  resolved: ResolvedLocalLlmModule;
}

// 记录已下载版本所需的输入
export interface LocalLlmRecordDownloadedVersionInput {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 清单原始字节的 sha256
  manifestSha256: string;
  // 下载完成时间（ISO-8601 字符串）；缺省时使用注入的时钟
  downloadedAt?: string;
}

// 配置存储所需的选项
export interface LocalLlmConfigStoreOptions {
  // 配置文件绝对路径，便于测试注入
  filePath: string;
  // 持久化前的可选完整校验钩子，返回失败时不会覆盖最后有效配置
  validateActiveModule?: (
    resolved: ResolvedLocalLlmModule,
  ) => LocalLlmResult<unknown> | Promise<LocalLlmResult<unknown>>;
  // 可注入的时钟，用于生成下载时间
  now?: () => Date;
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

// 判断值是否为可保存的后端
function isLocalLlmConfigBackend(
  value: unknown,
): value is LocalLlmConfigBackend {
  return (
    typeof value === 'string' &&
    (LOCAL_LLM_CONFIG_BACKENDS as readonly string[]).includes(value)
  );
}

// 判断值是否为合法的宿主机绝对路径
function isAbsoluteHostPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 32767 &&
    !value.includes('\0') &&
    path.isAbsolute(value)
  );
}

// 判断模块内路径是否位于根目录内部
function isPathInsideRoot(childPath: string, rootPath: string): boolean {
  const relative = path.relative(rootPath, childPath);
  return (
    relative.length > 0 &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

// 判断模块选择对象是否合法
function isValidModuleSelection(
  value: unknown,
): value is LocalLlmModuleSelection {
  if (!isRecord(value)) {
    return false;
  }
  if (
    value.kind !== 'folder' &&
    value.kind !== 'file' &&
    value.kind !== 'manifest'
  ) {
    return false;
  }
  if (!isAbsoluteHostPath(value.path)) {
    return false;
  }
  const segments = value.path.split(/[\\/]+/);
  return !segments.some((segment) => segment === '.' || segment === '..');
}

// 判断时间戳字符串是否可被解析
function isValidTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    !Number.isNaN(Date.parse(value))
  );
}

// 创建默认配置：未配置模块、默认后端、无下载记录
export function createDefaultLocalLlmConfig(): LocalLlmConfigData {
  return {
    version: LOCAL_LLM_CONFIG_STORE_VERSION,
    activeModule: null,
    backend: LOCAL_LLM_CONFIG_DEFAULT_BACKEND,
    downloadedVersion: null,
  };
}

// 从磁盘事务读取的未知值解析最后成功模块记录
function parseStoredActiveModule(
  value: unknown,
): LocalLlmStoredActiveModule | null {
  if (!isRecord(value) || !isValidModuleSelection(value.selection)) {
    return null;
  }
  const {
    moduleId,
    moduleVersion,
    manifestSha256,
    moduleRoot,
    manifestPath,
    entrypointPath,
    keyId,
  } = value;
  if (
    typeof moduleId !== 'string' ||
    !LOCAL_LLM_MODULE_ID_REGEX.test(moduleId)
  ) {
    return null;
  }
  if (
    typeof moduleVersion !== 'string' ||
    !LOCAL_LLM_MODULE_VERSION_REGEX.test(moduleVersion)
  ) {
    return null;
  }
  if (typeof manifestSha256 !== 'string' || !isLocalLlmSha256(manifestSha256)) {
    return null;
  }
  if (
    !isAbsoluteHostPath(moduleRoot) ||
    !isAbsoluteHostPath(manifestPath) ||
    !isAbsoluteHostPath(entrypointPath)
  ) {
    return null;
  }
  if (
    !isPathInsideRoot(manifestPath, moduleRoot) ||
    !isPathInsideRoot(entrypointPath, moduleRoot)
  ) {
    return null;
  }
  if (typeof keyId !== 'string' || keyId.length === 0 || keyId.length > 128) {
    return null;
  }
  return {
    selection: { kind: value.selection.kind, path: value.selection.path },
    moduleRoot,
    manifestPath,
    entrypointPath,
    manifestSha256,
    moduleId,
    moduleVersion,
    keyId,
  };
}

// 从磁盘读取的未知值解析已下载版本记录
function parseStoredDownloadedVersion(
  value: unknown,
): LocalLlmStoredDownloadedVersion | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.moduleId !== 'string' ||
    !LOCAL_LLM_MODULE_ID_REGEX.test(value.moduleId)
  ) {
    return null;
  }
  if (
    typeof value.moduleVersion !== 'string' ||
    !LOCAL_LLM_MODULE_VERSION_REGEX.test(value.moduleVersion)
  ) {
    return null;
  }
  if (
    typeof value.manifestSha256 !== 'string' ||
    !isLocalLlmSha256(value.manifestSha256)
  ) {
    return null;
  }
  if (!isValidTimestamp(value.downloadedAt)) {
    return null;
  }
  return {
    moduleId: value.moduleId,
    moduleVersion: value.moduleVersion,
    manifestSha256: value.manifestSha256,
    downloadedAt: value.downloadedAt,
  };
}

// 解析磁盘配置；版本或任一部分不合法时视为损坏
function parseStoredConfig(value: unknown): LocalLlmConfigData | null {
  if (!isRecord(value) || value.version !== LOCAL_LLM_CONFIG_STORE_VERSION) {
    return null;
  }
  if (!isLocalLlmConfigBackend(value.backend)) {
    return null;
  }
  const activeModule =
    value.activeModule === null
      ? null
      : parseStoredActiveModule(value.activeModule);
  if (value.activeModule !== null && activeModule === null) {
    return null;
  }
  const downloadedVersion =
    value.downloadedVersion === null
      ? null
      : parseStoredDownloadedVersion(value.downloadedVersion);
  if (value.downloadedVersion !== null && downloadedVersion === null) {
    return null;
  }
  return {
    version: LOCAL_LLM_CONFIG_STORE_VERSION,
    activeModule,
    backend: value.backend,
    downloadedVersion,
  };
}

// 把解析器结果转换为只含白名单字段的持久化记录
function toStoredActiveModule(
  resolved: ResolvedLocalLlmModule,
): LocalLlmStoredActiveModule | null {
  if (!isRecord(resolved)) {
    return null;
  }
  const selection = resolved.selection;
  if (!isValidModuleSelection(selection)) {
    return null;
  }
  const manifestCheck = validateLocalLlmModuleManifest(resolved.manifest);
  if (!manifestCheck.ok) {
    return null;
  }
  if (
    !isAbsoluteHostPath(resolved.moduleRoot) ||
    !isAbsoluteHostPath(resolved.manifestPath) ||
    !isAbsoluteHostPath(resolved.entrypointPath)
  ) {
    return null;
  }
  if (
    !isPathInsideRoot(resolved.manifestPath, resolved.moduleRoot) ||
    !isPathInsideRoot(resolved.entrypointPath, resolved.moduleRoot)
  ) {
    return null;
  }
  if (
    typeof resolved.manifestSha256 !== 'string' ||
    !isLocalLlmSha256(resolved.manifestSha256)
  ) {
    return null;
  }
  if (
    typeof resolved.keyId !== 'string' ||
    resolved.keyId.length === 0 ||
    resolved.keyId.length > 128
  ) {
    return null;
  }
  return {
    selection: { kind: selection.kind, path: selection.path },
    moduleRoot: resolved.moduleRoot,
    manifestPath: resolved.manifestPath,
    entrypointPath: resolved.entrypointPath,
    manifestSha256: resolved.manifestSha256,
    moduleId: manifestCheck.value.moduleId,
    moduleVersion: manifestCheck.value.moduleVersion,
    keyId: resolved.keyId,
  };
}

// 本地 LLM 配置存储，串行处理同一实例上的读写请求
export class LocalLlmConfigStore {
  // 配置文件绝对路径
  readonly filePath: string;

  // 持久化前的可选完整校验钩子
  private readonly validateActiveModule?: LocalLlmConfigStoreOptions['validateActiveModule'];

  // 可注入的时钟
  private readonly now: () => Date;

  // 串行队列的尾部承诺
  private queue: Promise<void> = Promise.resolve();

  // 创建配置存储实例
  constructor(options: LocalLlmConfigStoreOptions) {
    this.filePath = options.filePath;
    this.validateActiveModule = options.validateActiveModule;
    this.now = options.now ?? (() => new Date());
  }

  // 读取配置；文件缺失、损坏或不可读时返回默认未配置值
  async load(): Promise<LocalLlmConfigData> {
    return this.runExclusive(() => this.readConfigUnsafe());
  }

  // 保存最后成功模块；任何无效输入都不会覆盖已有有效配置
  async saveActiveModule(
    input: LocalLlmSaveActiveModuleInput,
  ): Promise<LocalLlmResult<LocalLlmConfigData>> {
    return this.runExclusive(async () => {
      try {
        const resolved = input?.resolved;
        const record = toStoredActiveModule(resolved);
        if (record === null) {
          return failure<LocalLlmConfigData>(
            LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid,
            {
              field: 'resolved_module',
            },
          );
        }
        if (this.validateActiveModule) {
          let verdict: LocalLlmResult<unknown>;
          try {
            verdict = await this.validateActiveModule(resolved);
          } catch {
            return failure<LocalLlmConfigData>(
              LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid,
              {
                reason: 'validation_threw',
              },
            );
          }
          if (!verdict.ok) {
            return { ok: false, fault: verdict.fault };
          }
        }
        return await this.persistChangeUnsafe((current) => ({
          ...current,
          activeModule: record,
        }));
      } catch {
        return failure<LocalLlmConfigData>(
          LOCAL_LLM_FAULT_CODES.configInvalid,
          {
            reason: 'save_active_module_failed',
          },
        );
      }
    });
  }

  // 保存用户选择的 Windows 后端
  async setBackend(
    backend: LocalLlmConfigBackend,
  ): Promise<LocalLlmResult<LocalLlmConfigData>> {
    if (!isLocalLlmConfigBackend(backend)) {
      return failure(LOCAL_LLM_FAULT_CODES.configInvalid, { field: 'backend' });
    }
    return this.runExclusive(() => {
      try {
        return this.persistChangeUnsafe((current) => ({ ...current, backend }));
      } catch {
        return Promise.resolve(
          failure<LocalLlmConfigData>(LOCAL_LLM_FAULT_CODES.configWriteFailed, {
            reason: 'write_failed',
          }),
        );
      }
    });
  }

  // 记录已下载版本信息；不会修改最后成功模块
  async recordDownloadedVersion(
    input: LocalLlmRecordDownloadedVersionInput,
  ): Promise<LocalLlmResult<LocalLlmConfigData>> {
    if (!isRecord(input)) {
      return failure(LOCAL_LLM_FAULT_CODES.configInvalid, {
        field: 'downloaded_version',
      });
    }
    if (
      typeof input.moduleId !== 'string' ||
      !LOCAL_LLM_MODULE_ID_REGEX.test(input.moduleId) ||
      typeof input.moduleVersion !== 'string' ||
      !LOCAL_LLM_MODULE_VERSION_REGEX.test(input.moduleVersion) ||
      typeof input.manifestSha256 !== 'string' ||
      !isLocalLlmSha256(input.manifestSha256)
    ) {
      return failure(LOCAL_LLM_FAULT_CODES.configInvalid, {
        field: 'downloaded_version',
      });
    }
    let downloadedAt: string;
    if (input.downloadedAt === undefined) {
      try {
        downloadedAt = this.now().toISOString();
      } catch {
        return failure(LOCAL_LLM_FAULT_CODES.configInvalid, {
          field: 'downloaded_at',
        });
      }
    } else if (isValidTimestamp(input.downloadedAt)) {
      downloadedAt = input.downloadedAt;
    } else {
      return failure(LOCAL_LLM_FAULT_CODES.configInvalid, {
        field: 'downloaded_at',
      });
    }
    // 只复制白名单字段，忽略调用方附带的任何额外内容
    const downloadedVersion: LocalLlmStoredDownloadedVersion = {
      moduleId: input.moduleId,
      moduleVersion: input.moduleVersion,
      manifestSha256: input.manifestSha256,
      downloadedAt,
    };
    return this.runExclusive(() =>
      this.persistChangeUnsafe((current) => ({
        ...current,
        downloadedVersion,
      })),
    );
  }

  // 清除最后成功模块配置，保留后端选择与已下载版本信息
  async clearActiveModule(): Promise<LocalLlmResult<LocalLlmConfigData>> {
    return this.runExclusive(() =>
      this.persistChangeUnsafe((current) => ({
        ...current,
        activeModule: null,
      })),
    );
  }

  // 把任务排入串行队列，前一个任务失败也不会阻塞后续任务
  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  // 读取并解析配置文件，任何异常都回退到默认配置
  private async readConfigUnsafe(): Promise<LocalLlmConfigData> {
    let rawText: string;
    try {
      rawText = await readFile(this.filePath, 'utf8');
    } catch {
      return createDefaultLocalLlmConfig();
    }
    try {
      const normalizedText = rawText.startsWith('\uFEFF')
        ? rawText.slice(1)
        : rawText;
      const parsed: unknown = JSON.parse(normalizedText);
      return parseStoredConfig(parsed) ?? createDefaultLocalLlmConfig();
    } catch {
      return createDefaultLocalLlmConfig();
    }
  }

  // 在最新配置上应用变更并原子写回
  private async persistChangeUnsafe(
    mutate: (current: LocalLlmConfigData) => LocalLlmConfigData,
  ): Promise<LocalLlmResult<LocalLlmConfigData>> {
    try {
      const current = await this.readConfigUnsafe();
      const next = mutate(current);
      const written = await this.writeConfigUnsafe(next);
      if (!written) {
        return failure(LOCAL_LLM_FAULT_CODES.configWriteFailed, {
          reason: 'write_failed',
        });
      }
      return { ok: true, value: next };
    } catch {
      return failure(LOCAL_LLM_FAULT_CODES.configWriteFailed, {
        reason: 'write_failed',
      });
    }
  }

  // 先写同目录临时文件再原子替换目标文件
  private async writeConfigUnsafe(
    config: LocalLlmConfigData,
  ): Promise<boolean> {
    const tempPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await writeFile(tempPath, `${JSON.stringify(config, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
      });
      await rename(tempPath, this.filePath);
      return true;
    } catch {
      await rm(tempPath, { force: true }).catch(() => undefined);
      return false;
    }
  }
}
