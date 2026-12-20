/**
 * Super Agent 外部模块共享契约。
 *
 * 模块清单、签名与加载状态只通过本契约传递；与 local-llm 使用独立的
 * module kind、hostProtocol 和 trusted-keys 资源。
 */

// 模块清单文件名
export const SUPER_AGENT_MODULE_MANIFEST_FILE = 'super-agent-module.json';

// 分离签名文件名
export const SUPER_AGENT_MODULE_SIGNATURE_FILE = 'super-agent-module.sig.json';

// 模块清单类型
export const SUPER_AGENT_MODULE_KIND = 'yuna-super-agent-module';

// 模块清单 schema 版本
export const SUPER_AGENT_MODULE_SCHEMA_VERSION = 1;

// 宿主协议版本
export const SUPER_AGENT_HOST_PROTOCOL_VERSION = 1;

// 支持的宿主平台
export const SUPER_AGENT_PLATFORMS = ['win32', 'darwin', 'linux'] as const;

// 支持的 CPU 架构
export const SUPER_AGENT_ARCHS = ['x64', 'arm64'] as const;

// 安全相对路径
export const SUPER_AGENT_SAFE_RELATIVE_PATH_REGEX =
  /^(?![\\/])(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[A-Za-z0-9._@+-]+(?:[\\/][A-Za-z0-9._@+-]+)*$/;

// sha256 十六进制文本
export const SUPER_AGENT_SHA256_REGEX = /^[a-f0-9]{64}$/;

// 模块 ID
export const SUPER_AGENT_MODULE_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,127}$/;

// 模块版本（语义化版本三段式）
export const SUPER_AGENT_MODULE_VERSION_REGEX =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

// 宿主平台类型
export type SuperAgentPlatform = (typeof SUPER_AGENT_PLATFORMS)[number];

// CPU 架构类型
export type SuperAgentArch = (typeof SUPER_AGENT_ARCHS)[number];

// 模块选择：只支持文件夹
export interface SuperAgentModuleSelection {
  kind: 'folder';
  path: string;
}

// 模块文件条目
export interface SuperAgentModuleFile {
  path: string;
  sha256: string;
}

// 宿主协议兼容范围
export interface SuperAgentHostProtocol {
  min: number;
  max: number;
}

// 模块清单
export interface SuperAgentModuleManifest {
  kind: typeof SUPER_AGENT_MODULE_KIND;
  schemaVersion: typeof SUPER_AGENT_MODULE_SCHEMA_VERSION;
  moduleId: string;
  moduleVersion: string;
  hostProtocol: SuperAgentHostProtocol;
  platform: SuperAgentPlatform;
  arch: SuperAgentArch;
  entrypoint: string;
  files: SuperAgentModuleFile[];
}

// 清单分离签名
export interface SuperAgentManifestSignature {
  algorithm: 'ed25519';
  keyId: string;
  signature: string;
}

// 已解析并通过校验的模块
export interface ResolvedSuperAgentModule {
  selection: SuperAgentModuleSelection;
  moduleRoot: string;
  manifestPath: string;
  manifestSha256: string;
  manifest: SuperAgentModuleManifest;
  entrypointPath: string;
  keyId: string;
}

// 前端可见的模块摘要
export interface SuperAgentModuleSummary {
  moduleId: string;
  moduleVersion: string;
  platform: SuperAgentPlatform;
  arch: SuperAgentArch;
}

// 稳定故障码
export type SuperAgentFaultCode =
  | 'module_selection_invalid'
  | 'module_not_found'
  | 'module_manifest_unreadable'
  | 'module_manifest_invalid'
  | 'module_manifest_signature_invalid'
  | 'module_manifest_key_untrusted'
  | 'module_platform_unsupported'
  | 'module_protocol_unsupported'
  | 'module_file_invalid'
  | 'module_file_missing'
  | 'module_file_hash_mismatch'
  | 'module_entrypoint_invalid'
  | 'process_spawn_failed'
  | 'process_start_timeout'
  | 'process_exited'
  | 'invalid_request'
  | 'internal_error';

// 诊断详情值
export type SuperAgentFaultDetail = Record<
  string,
  string | number | boolean | null
>;

// 结构化的稳定故障
export interface SuperAgentFault {
  code: SuperAgentFaultCode;
  detail: SuperAgentFaultDetail | null;
}

// 结果包装
export type SuperAgentResult<T> =
  | { ok: true; value: T }
  | { ok: false; fault: SuperAgentFault };

// 加载器状态
export type SuperAgentManagerState =
  | 'unconfigured'
  | 'validating'
  | 'starting'
  | 'ready'
  | 'stopped'
  | 'stopping'
  | 'failed';

// 加载器快照
export interface SuperAgentSnapshot {
  revision: number;
  updatedAt: string;
  managerState: SuperAgentManagerState;
  configured: boolean;
  module: SuperAgentModuleSummary | null;
  userMessage: string | null;
  canSelectModule: boolean;
  port: number | null;
}

// 统一的加载器不可用提示
export const SUPER_AGENT_UNAVAILABLE_MESSAGE = 'Super Agent 后端暂不可用。';

// 统一的用户可见失败提示
export function createSuperAgentFault(input: {
  code: SuperAgentFaultCode;
  detail?: SuperAgentFaultDetail | null;
}): SuperAgentFault {
  return { code: input.code, detail: input.detail ?? null };
}

// 管理路由
export const SUPER_AGENT_MODULE_ROUTES = {
  snapshot: { name: 'SuperAgentModuleSnapshot', path: '/super-agent/module/snapshot' },
  selectModule: { name: 'SuperAgentModuleSelect', path: '/super-agent/module/select' },
  clearModule: { name: 'SuperAgentModuleClear', path: '/super-agent/module/clear' },
  start: { name: 'SuperAgentModuleStart', path: '/super-agent/module/start' },
  logTail: { name: 'SuperAgentLogTail', path: '/super-agent/module/logs' },
} as const;
