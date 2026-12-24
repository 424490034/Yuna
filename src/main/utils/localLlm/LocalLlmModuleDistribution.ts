/**
 * 本地 LLM 模块分发清单、安装进度与端口类型。
 *
 * 分发清单只来自主进程受信配置；渲染层只能触发安装动作并提交模块标识与版本号，
 * 不得传入下载地址。进度数据只包含模块标识、安装阶段、相对文件路径与下载中心原始进度，
 * 可直接映射为主进程状态事件，不包含宿主机绝对路径。
 */

import {
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_MODULE_ID_REGEX,
  LOCAL_LLM_MODULE_VERSION_REGEX,
  LOCAL_LLM_PLATFORMS,
  createLocalLlmFault,
  isLocalLlmSha256,
  isSafeLocalLlmRelativePath,
  type LocalLlmArch,
  type LocalLlmDiagnosticDetail,
  type LocalLlmFault,
  type LocalLlmFaultCode,
  type LocalLlmModuleSelection,
  type LocalLlmPlatform,
  type LocalLlmResult,
  type ResolvedLocalLlmModule,
} from '../../../shared/localLlm/contracts';
import type { DownloadTaskSourceId } from '../../../shared/download/taskSource';
import type { Aria2DownloadProgress } from '../aiRuntime/downloadCenter/aria2Download';

// 模块分发清单的 schema 版本
export const LOCAL_LLM_MODULE_DISTRIBUTION_SCHEMA_VERSION = 1;

// 本地 LLM 模块下载在下载中心使用的来源标识，前缀与本地模型分组一致
export const LOCAL_LLM_MODULE_DOWNLOAD_SOURCE: DownloadTaskSourceId = 'ide.local-model.llm';

// 安装进度阶段清单
export const LOCAL_LLM_MODULE_INSTALL_PHASES = [
  'preparing',
  'downloading',
  'verifying',
  'validating',
  'activating',
  'completed',
] as const;

// 安装进度阶段类型
export type LocalLlmModuleInstallPhase = (typeof LOCAL_LLM_MODULE_INSTALL_PHASES)[number];

// 分发清单中的单个文件条目
export interface LocalLlmModuleDistributionFile {
  // 模块根目录内的安全相对路径
  path: string;
  // 文件内容的 sha256，必须为 64 位小写十六进制
  sha256: string;
  // 由下载中心按顺序尝试的镜像 URL 列表
  urls: readonly string[];
}

// 一个可安装的模块版本分发条目
export interface LocalLlmModuleDistributionEntry {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 目标平台
  platform: LocalLlmPlatform;
  // 目标 CPU 架构
  arch: LocalLlmArch;
  // 包内文件清单，至少一项
  files: readonly LocalLlmModuleDistributionFile[];
}

// 主进程受信配置提供的模块分发清单
export interface LocalLlmModuleDistribution {
  // 分发清单 schema 版本
  schemaVersion: typeof LOCAL_LLM_MODULE_DISTRIBUTION_SCHEMA_VERSION;
  // 可安装的模块分发条目
  entries: readonly LocalLlmModuleDistributionEntry[];
}

// 安装请求，只允许模块标识、版本号与取消信号，不接受任何 URL
export interface LocalLlmModuleInstallRequest {
  // 要安装的模块唯一标识
  moduleId: string;
  // 要安装的模块版本号
  moduleVersion: string;
  // 调用方的取消信号
  signal?: AbortSignal;
}

// 主进程可映射为状态事件的安装进度；download 为下载中心原始进度，不在此处重新计算
export interface LocalLlmModuleInstallProgress {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 当前安装阶段
  phase: LocalLlmModuleInstallPhase;
  // 当前文件序号，无当前文件时为 null
  fileIndex: number | null;
  // 分发清单中的文件总数
  fileCount: number;
  // 当前文件的相对路径，无当前文件时为 null
  filePath: string | null;
  // 下载中心上报的当前文件原始进度，非下载阶段或尚未开始时为 null
  download: Aria2DownloadProgress | null;
}

// 验证通过后交给配置更新的有效模块信息
export interface LocalLlmModuleActivation {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 最终版本目录绝对路径，仅存在于主进程
  moduleRoot: string;
  // 交给模块解析器的文件夹选择
  selection: LocalLlmModuleSelection;
}

// 安装成功值
export interface LocalLlmInstalledModule extends LocalLlmModuleActivation {
  // 是否复用了已存在的有效版本目录
  reusedExisting: boolean;
}

// 安装器使用的宿主平台与架构
export interface LocalLlmModuleInstallerHost {
  // 宿主平台
  platform: LocalLlmPlatform;
  // 宿主 CPU 架构
  arch: LocalLlmArch;
}

// 安装器依赖的解析验证与配置更新端口
export interface LocalLlmModuleInstallerPorts {
  // 校验并解析指定暂存/版本目录；集成时注入真实的模块解析器
  resolveModule: (selection: LocalLlmModuleSelection) => Promise<LocalLlmResult<ResolvedLocalLlmModule>>;
  // 仅在模块校验通过且版本目录就绪后调用；实现方必须原子更新配置并在失败时保留旧配置
  activateModule: (activation: LocalLlmModuleActivation) => Promise<LocalLlmResult<void>>;
}

// 本地 LLM 模块安装器构造参数
export interface LocalLlmModuleInstallerOptions extends LocalLlmModuleInstallerPorts {
  // 主进程控制的安装根目录，版本目录与暂存目录都在其下
  installRoot: string;
  // 主进程受信配置提供的完整模块分发清单
  distribution: LocalLlmModuleDistribution;
  // 宿主平台与架构；缺省时读取当前进程
  host?: LocalLlmModuleInstallerHost;
  // 安装进度回调，用于映射主进程状态事件
  onProgress?: (progress: LocalLlmModuleInstallProgress) => void;
}

// 构造指定故障码的失败结果
function createFailure<T>(
  code: LocalLlmFaultCode,
  detail?: LocalLlmDiagnosticDetail,
): LocalLlmResult<T> {
  return { ok: false, fault: createLocalLlmFault({ code, detail: detail ?? null }) };
}

// 构造分发清单配置错误的故障对象
function createDistributionFault(reason: string, field: string): LocalLlmFault {
  return createLocalLlmFault({
    code: LOCAL_LLM_FAULT_CODES.configInvalid,
    detail: { field, reason },
  });
}

// 校验单个分发条目的文件清单与下载地址列表
function validateDistributionFiles(entry: LocalLlmModuleDistributionEntry): LocalLlmFault | null {
  // 文件清单必须非空
  if (!Array.isArray(entry.files) || entry.files.length === 0) {
    return createDistributionFault('files_empty', 'files');
  }
  // 已声明的相对路径集合，用于重复与父子路径冲突检查
  const knownPaths = new Set<string>();
  for (const file of entry.files) {
    // 运行时防御：受信配置也必须是对象条目
    if (typeof file !== 'object' || file === null) {
      return createDistributionFault('file_entry_invalid', 'files');
    }
    // 相对路径不得越出模块根目录
    if (typeof file.path !== 'string' || !isSafeLocalLlmRelativePath(file.path)) {
      return createDistributionFault('path_unsafe', 'files');
    }
    // sha256 必须符合契约的 64 位小写十六进制格式
    if (typeof file.sha256 !== 'string' || !isLocalLlmSha256(file.sha256)) {
      return createDistributionFault('hash_invalid', 'files');
    }
    // 同一相对路径只能声明一次
    if (knownPaths.has(file.path)) {
      return createDistributionFault('path_duplicate', 'files');
    }
    knownPaths.add(file.path);
    // 每个文件至少需要一个非空镜像地址
    if (!Array.isArray(file.urls) || file.urls.length === 0) {
      return createDistributionFault('urls_empty', 'files');
    }
    for (const url of file.urls) {
      // 镜像地址必须是非空字符串，具体传输由下载中心负责
      if (typeof url !== 'string' || url.trim().length === 0) {
        return createDistributionFault('url_invalid', 'files');
      }
    }
  }
  for (const file of entry.files) {
    // 逐级检查父路径是否已被声明为文件，避免落盘冲突
    const segments = file.path.split('/');
    for (let index = 1; index < segments.length; index += 1) {
      // 当前文件的某个父目录
      const parentPath = segments.slice(0, index).join('/');
      if (knownPaths.has(parentPath)) {
        return createDistributionFault('path_conflict', 'files');
      }
    }
  }
  return null;
}

// 校验选中的分发条目结构
function validateDistributionEntry(entry: LocalLlmModuleDistributionEntry): LocalLlmFault | null {
  // 模块标识必须符合契约格式
  if (typeof entry.moduleId !== 'string' || !LOCAL_LLM_MODULE_ID_REGEX.test(entry.moduleId)) {
    return createDistributionFault('module_id_invalid', 'moduleId');
  }
  // 版本号必须符合契约的语义化版本格式
  if (
    typeof entry.moduleVersion !== 'string' ||
    !LOCAL_LLM_MODULE_VERSION_REGEX.test(entry.moduleVersion)
  ) {
    return createDistributionFault('module_version_invalid', 'moduleVersion');
  }
  // 平台必须是契约支持的值
  if (!LOCAL_LLM_PLATFORMS.includes(entry.platform)) {
    return createDistributionFault('platform_invalid', 'platform');
  }
  // CPU 架构必须是契约支持的值
  if (!LOCAL_LLM_ARCHS.includes(entry.arch)) {
    return createDistributionFault('arch_invalid', 'arch');
  }
  return validateDistributionFiles(entry);
}

// 校验安装请求中的模块标识与版本号，拒绝渲染层传入的非法标识
export function validateLocalLlmModuleInstallTarget(input: {
  moduleId: unknown;
  moduleVersion: unknown;
}): LocalLlmResult<void> {
  // 模块标识必须是契约允许的格式
  if (
    typeof input.moduleId !== 'string' ||
    !LOCAL_LLM_MODULE_ID_REGEX.test(input.moduleId)
  ) {
    return createFailure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      field: 'module_id',
      reason: 'invalid_module_id',
    });
  }
  // 版本号必须是契约允许的语义化版本
  if (
    typeof input.moduleVersion !== 'string' ||
    !LOCAL_LLM_MODULE_VERSION_REGEX.test(input.moduleVersion)
  ) {
    return createFailure(LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid, {
      field: 'module_version',
      reason: 'invalid_module_version',
    });
  }
  return { ok: true, value: undefined };
}

// 按模块标识、版本、平台与架构从受信分发清单中选出唯一可安装条目
export function selectLocalLlmModuleDistributionEntry(input: {
  distribution: LocalLlmModuleDistribution;
  host: LocalLlmModuleInstallerHost;
  moduleId: string;
  moduleVersion: string;
}): LocalLlmResult<LocalLlmModuleDistributionEntry> {
  const { distribution, host, moduleId, moduleVersion } = input;
  // 分发清单结构与版本必须符合约定
  if (
    !distribution ||
    distribution.schemaVersion !== LOCAL_LLM_MODULE_DISTRIBUTION_SCHEMA_VERSION ||
    !Array.isArray(distribution.entries)
  ) {
    return createFailure(LOCAL_LLM_FAULT_CODES.configInvalid, {
      field: 'distribution',
      reason: 'invalid_distribution',
    });
  }
  // 先按模块标识与版本筛选，未找到说明分发清单未提供该版本
  const candidates = distribution.entries.filter(
    (entry) => entry.moduleId === moduleId && entry.moduleVersion === moduleVersion,
  );
  if (candidates.length === 0) {
    return createFailure(LOCAL_LLM_FAULT_CODES.moduleNotFound, {
      module_id: moduleId,
      module_version: moduleVersion,
    });
  }
  // 再匹配宿主平台
  const platformCandidates = candidates.filter((entry) => entry.platform === host.platform);
  if (platformCandidates.length === 0) {
    return createFailure(LOCAL_LLM_FAULT_CODES.platformUnsupported, {
      host_platform: host.platform,
      module_id: moduleId,
      module_version: moduleVersion,
    });
  }
  // 最后匹配 CPU 架构
  const archCandidates = platformCandidates.filter((entry) => entry.arch === host.arch);
  if (archCandidates.length === 0) {
    return createFailure(LOCAL_LLM_FAULT_CODES.archUnsupported, {
      host_arch: host.arch,
      module_id: moduleId,
      module_version: moduleVersion,
    });
  }
  if (archCandidates.length > 1) {
    return createFailure(LOCAL_LLM_FAULT_CODES.configInvalid, {
      field: 'entries',
      reason: 'duplicate_entry',
    });
  }
  // 唯一命中的分发条目
  const selected = archCandidates[0];
  // 命中条目的结构或内容不合法时拒绝安装
  const entryFault = validateDistributionEntry(selected);
  if (entryFault) {
    return { ok: false, fault: entryFault };
  }
  return { ok: true, value: selected };
}
