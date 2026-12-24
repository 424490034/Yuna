/**
 * 本地 LLM 增值模块的共享契约。
 *
 * 本文件只包含跨进程、跨语言可复用的类型、常量与纯函数；
 * 结构校验与引擎响应解析位于 validation.ts，JSON Schema 由该文件的 Zod 定义生成。
 *
 * 引擎 JSON 响应统一使用 LocalLlmResult 信封：成功为 { ok: true, value: DTO }，失败为 { ok: false, fault }；
 * 请求体直接使用对应请求 DTO。流式对话以 text/event-stream 返回 OpenAI 兼容分片，结束标记为 data: [DONE]，
 * 中途失败时发送 event: error 与失败信封。
 */

// 本地 LLM 模块清单的类型标识
export const LOCAL_LLM_MODULE_KIND = 'yuna-local-llm-module';

// 本地 LLM 模块清单的 schema 版本
export const LOCAL_LLM_MODULE_SCHEMA_VERSION = 1;

// 本地 LLM 引擎 HTTP 协议版本
export const LOCAL_LLM_PROTOCOL_VERSION = 1;

// 本地 LLM 契约 JSON Schema 文件名
export const LOCAL_LLM_V1_JSON_SCHEMA_FILE_NAME = 'local-llm-v1.schema.json';

// 本地 LLM 模块根目录下的清单文件名
export const LOCAL_LLM_MODULE_MANIFEST_FILE_NAME = 'local-llm-module.json';

// 本地 LLM 模块根目录下的分离签名文件名
export const LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME = 'local-llm-module.sig.json';

// 用户侧统一不可用提示，任何故障都只能展示这一条文案
export const LOCAL_LLM_UNAVAILABLE_MESSAGE = '此功能为增值功能，请联系开发者开通或获取支持。';

// 用户侧统一不可用提示的字面量类型
export type LocalLlmUnavailableMessage = typeof LOCAL_LLM_UNAVAILABLE_MESSAGE;

// 本地 LLM provider 标识
export const LOCAL_LLM_PROVIDER_ID = 'local-llm';

// 本地模型地址前缀
export const LOCAL_LLM_MODEL_ADDRESS_PREFIX = `${LOCAL_LLM_PROVIDER_ID}:`;

// 默认的模型首次请求就绪等待阈值（毫秒）
export const LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS = 300000;

// 模型就绪等待阈值的最小值（毫秒）
export const LOCAL_LLM_MIN_READINESS_TIMEOUT_MS = 300000;

// 本地引擎只允许绑定的回环地址
export const LOCAL_LLM_LOOPBACK_HOST = '127.0.0.1';

// 引擎访问令牌的环境变量名
export const LOCAL_LLM_ENV_TOKEN = 'YUNA_LOCAL_LLM_TOKEN';

// 引擎数据目录的环境变量名
export const LOCAL_LLM_ENV_DATA_DIR = 'YUNA_LOCAL_LLM_DATA_DIR';

// 引擎鉴权请求头名称
export const LOCAL_LLM_AUTH_HEADER_NAME = 'Authorization';

// 引擎鉴权请求头使用的方案名
export const LOCAL_LLM_AUTH_SCHEME = 'Bearer';

// 引擎鉴权请求头前缀
export const LOCAL_LLM_AUTH_HEADER_PREFIX = `${LOCAL_LLM_AUTH_SCHEME} `;

// 引擎流式响应的 data 行前缀
export const LOCAL_LLM_SSE_DATA_PREFIX = 'data: ';

// 引擎流式响应的结束标记
export const LOCAL_LLM_SSE_DONE_MARKER = '[DONE]';

// 引擎流式响应中表示错误的 SSE 事件名
export const LOCAL_LLM_SSE_ERROR_EVENT = 'error';

// 正则中匹配 NUL 字符的转义文本，单独拼接以避免字面量包含控制字符
const LOCAL_LLM_REGEX_NUL_ESCAPE = '\\u0000';

// 模块内相对路径的正则：仅允许正斜杠、无绝对路径、无空段、无点段、无 NUL、无盘符
export const LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX = new RegExp(
  `^(?![A-Za-z]:)(?!\\/)(?!.*\\\\)(?!.*${LOCAL_LLM_REGEX_NUL_ESCAPE})(?!.*(?:^|\\/)\\.\\.?(?:\\/|$))(?!.*\\/\\/)(?!.*\\/$).+$`,
);

// 模块文件 sha256 的正则：64 位小写十六进制
export const LOCAL_LLM_SHA256_REGEX = /^[a-f0-9]{64}$/;

// 模块 ID 的正则
export const LOCAL_LLM_MODULE_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,127}$/;

// 模块版本的正则，采用语义化版本三段式
export const LOCAL_LLM_MODULE_VERSION_REGEX =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

// 诊断详情 key 的正则：小写下划线命名，且不得包含堆栈、令牌等敏感词
export const LOCAL_LLM_DIAGNOSTIC_KEY_REGEX =
  /^(?!.*(?:stack|trace|token|secret|password|authorization|cookie|credential|api_key))[a-z][a-z0-9_]{0,63}$/;

// 支持的宿主平台清单
export const LOCAL_LLM_PLATFORMS = ['win32', 'darwin', 'linux'] as const;

// 宿主平台类型
export type LocalLlmPlatform = (typeof LOCAL_LLM_PLATFORMS)[number];

// 支持的 CPU 架构清单
export const LOCAL_LLM_ARCHS = ['x64', 'arm64'] as const;

// CPU 架构类型
export type LocalLlmArch = (typeof LOCAL_LLM_ARCHS)[number];

// 管理器状态清单
export const LOCAL_LLM_MANAGER_STATES = [
  'unconfigured',
  'validating',
  'starting',
  'ready',
  'unavailable',
] as const;

// 管理器状态类型
export type LocalLlmManagerState = (typeof LOCAL_LLM_MANAGER_STATES)[number];

// 模型实例状态清单
export const LOCAL_LLM_INSTANCE_STATES = [
  'unloaded',
  'queued',
  'loading',
  'ready',
  'busy',
  'idle',
  'unloading',
  'faulted',
] as const;

// 模型实例状态类型
export type LocalLlmInstanceState = (typeof LOCAL_LLM_INSTANCE_STATES)[number];

// 推理后端类型清单
export const LOCAL_LLM_BACKEND_KINDS = ['cpu', 'cuda', 'rocm', 'vulkan', 'metal'] as const;

// 推理后端类型
export type LocalLlmBackendKind = (typeof LOCAL_LLM_BACKEND_KINDS)[number];

// 显卡厂商标识清单
export const LOCAL_LLM_GPU_VENDORS = ['nvidia', 'amd', 'intel', 'apple', 'other'] as const;

// 显卡厂商标识类型
export type LocalLlmGpuVendor = (typeof LOCAL_LLM_GPU_VENDORS)[number];

// 键值缓存量化类型清单
export const LOCAL_LLM_KV_CACHE_TYPES = [
  'f16',
  'bf16',
  'q8_0',
  'q4_0',
  'q4_1',
  'q5_0',
  'q5_1',
] as const;

// 键值缓存量化类型
export type LocalLlmKvCacheType = (typeof LOCAL_LLM_KV_CACHE_TYPES)[number];

// 草稿模型投机解码类型清单
export const LOCAL_LLM_DRAFT_KINDS = ['draft-simple', 'draft-eagle3', 'draft-mtp'] as const;

// 草稿模型投机解码类型
export type LocalLlmDraftKind = (typeof LOCAL_LLM_DRAFT_KINDS)[number];

// 草稿采样方式清单
export const LOCAL_LLM_DRAFT_SAMPLINGS = ['auto', 'greedy', 'probabilistic'] as const;

// 草稿采样方式
export type LocalLlmDraftSampling = (typeof LOCAL_LLM_DRAFT_SAMPLINGS)[number];

// 草稿模型放置位置清单
export const LOCAL_LLM_DRAFT_GPU_MODES = ['auto', 'gpu', 'cpu'] as const;

// 草稿模型放置位置
export type LocalLlmDraftGpu = (typeof LOCAL_LLM_DRAFT_GPU_MODES)[number];

// MoE 专家卸载模式清单
export const LOCAL_LLM_CPU_MOE_MODES = ['off', 'all', 'custom'] as const;

// MoE 专家卸载模式
export type LocalLlmCpuMoeMode = (typeof LOCAL_LLM_CPU_MOE_MODES)[number];

// 思考模式清单
export const LOCAL_LLM_THINKING_MODES = ['auto', 'on', 'off'] as const;

// 思考模式
export type LocalLlmThinkingMode = (typeof LOCAL_LLM_THINKING_MODES)[number];

// 健康响应可声明的引擎特性清单
export const LOCAL_LLM_HEALTH_FEATURES = [
  'streaming',
  'vision',
  'tool-calling',
  'reasoning',
  'speculative-decoding',
  'lora',
] as const;

// 健康响应可声明的引擎特性类型
export type LocalLlmHealthFeature = (typeof LOCAL_LLM_HEALTH_FEATURES)[number];

// 模型加载进度阶段清单
export const LOCAL_LLM_LOAD_PHASES = ['queued', 'preparing', 'loading_weights', 'warming_up'] as const;

// 模型加载进度阶段类型
export type LocalLlmLoadPhase = (typeof LOCAL_LLM_LOAD_PHASES)[number];

// 前端派生操作类型清单
export const LOCAL_LLM_ACTIVITY_KINDS = [
  'validating',
  'starting',
  'scanning',
  'loading',
  'unloading',
  'downloading',
] as const;

// 前端派生操作类型
export type LocalLlmActivityKind = (typeof LOCAL_LLM_ACTIVITY_KINDS)[number];

// 模型角色清单
export const LOCAL_LLM_MODEL_ROLES = ['primary', 'mmproj', 'draft', 'lora'] as const;

// 模型角色类型
export type LocalLlmModelRole = (typeof LOCAL_LLM_MODEL_ROLES)[number];

// 引擎流式响应可出现的结束原因清单
export const LOCAL_LLM_CHAT_FINISH_REASONS = [
  'stop',
  'length',
  'tool_calls',
  'content_filter',
  'function_call',
] as const;

// 引擎流式响应结束原因类型
export type LocalLlmChatFinishReason = (typeof LOCAL_LLM_CHAT_FINISH_REASONS)[number];

// 对话角色清单
export const LOCAL_LLM_CHAT_ROLES = ['system', 'developer', 'user', 'assistant', 'tool'] as const;

// 对话角色类型
export type LocalLlmChatRole = (typeof LOCAL_LLM_CHAT_ROLES)[number];

// 稳定故障码清单，顺序即冻结顺序，Wire 值使用蛇形命名
export const LOCAL_LLM_FAULT_CODE_LIST = [
  'module_not_configured',
  'module_selection_invalid',
  'module_not_found',
  'module_unreadable',
  'module_manifest_invalid',
  'module_manifest_unknown_field',
  'module_manifest_path_unsafe',
  'module_manifest_hash_invalid',
  'module_manifest_entrypoint_missing',
  'module_manifest_duplicate_file',
  'module_manifest_signature_missing',
  'module_manifest_signature_invalid',
  'module_manifest_key_untrusted',
  'module_file_missing',
  'module_file_hash_mismatch',
  'module_file_symlink_rejected',
  'platform_unsupported',
  'arch_unsupported',
  'protocol_incompatible',
  'config_invalid',
  'config_write_failed',
  'download_failed',
  'download_cancelled',
  'process_spawn_failed',
  'process_start_failed',
  'process_handshake_failed',
  'process_handshake_timeout',
  'process_health_failed',
  'process_health_timeout',
  'process_termination_failed',
  'engine_exited',
  'engine_unavailable',
  'engine_auth_failed',
  'engine_request_failed',
  'engine_timeout',
  'engine_protocol_error',
  'engine_request_invalid',
  'model_scan_failed',
  'model_not_found',
  'model_unsupported',
  'model_insufficient_memory',
  'model_load_failed',
  'model_load_timeout',
  'model_unload_failed',
  'model_unload_blocked',
  'instance_not_found',
  'capability_unsupported',
  'chat_request_invalid',
  'chat_failed',
  'chat_cancelled',
  'startup_lock_failed',
  'internal_error',
  'unknown_error',
] as const;

// 稳定故障码类型
export type LocalLlmFaultCode = (typeof LOCAL_LLM_FAULT_CODE_LIST)[number];

// 稳定故障码的命名引用表
export const LOCAL_LLM_FAULT_CODES = {
  moduleNotConfigured: 'module_not_configured',
  moduleSelectionInvalid: 'module_selection_invalid',
  moduleNotFound: 'module_not_found',
  moduleUnreadable: 'module_unreadable',
  moduleManifestInvalid: 'module_manifest_invalid',
  moduleManifestUnknownField: 'module_manifest_unknown_field',
  moduleManifestPathUnsafe: 'module_manifest_path_unsafe',
  moduleManifestHashInvalid: 'module_manifest_hash_invalid',
  moduleManifestEntrypointMissing: 'module_manifest_entrypoint_missing',
  moduleManifestDuplicateFile: 'module_manifest_duplicate_file',
  moduleManifestSignatureMissing: 'module_manifest_signature_missing',
  moduleManifestSignatureInvalid: 'module_manifest_signature_invalid',
  moduleManifestKeyUntrusted: 'module_manifest_key_untrusted',
  moduleFileMissing: 'module_file_missing',
  moduleFileHashMismatch: 'module_file_hash_mismatch',
  moduleFileSymlinkRejected: 'module_file_symlink_rejected',
  platformUnsupported: 'platform_unsupported',
  archUnsupported: 'arch_unsupported',
  protocolIncompatible: 'protocol_incompatible',
  configInvalid: 'config_invalid',
  configWriteFailed: 'config_write_failed',
  downloadFailed: 'download_failed',
  downloadCancelled: 'download_cancelled',
  processSpawnFailed: 'process_spawn_failed',
  processStartFailed: 'process_start_failed',
  processHandshakeFailed: 'process_handshake_failed',
  processHandshakeTimeout: 'process_handshake_timeout',
  processHealthFailed: 'process_health_failed',
  processHealthTimeout: 'process_health_timeout',
  processTerminationFailed: 'process_termination_failed',
  engineExited: 'engine_exited',
  engineUnavailable: 'engine_unavailable',
  engineAuthFailed: 'engine_auth_failed',
  engineRequestFailed: 'engine_request_failed',
  engineTimeout: 'engine_timeout',
  engineProtocolError: 'engine_protocol_error',
  engineRequestInvalid: 'engine_request_invalid',
  modelScanFailed: 'model_scan_failed',
  modelNotFound: 'model_not_found',
  modelUnsupported: 'model_unsupported',
  modelInsufficientMemory: 'model_insufficient_memory',
  modelLoadFailed: 'model_load_failed',
  modelLoadTimeout: 'model_load_timeout',
  modelUnloadFailed: 'model_unload_failed',
  modelUnloadBlocked: 'model_unload_blocked',
  instanceNotFound: 'instance_not_found',
  capabilityUnsupported: 'capability_unsupported',
  chatRequestInvalid: 'chat_request_invalid',
  chatFailed: 'chat_failed',
  chatCancelled: 'chat_cancelled',
  startupLockFailed: 'startup_lock_failed',
  internalError: 'internal_error',
  unknownError: 'unknown_error',
} as const satisfies Record<string, LocalLlmFaultCode>;

// 模块清单中的宿主协议兼容范围
export interface LocalLlmHostProtocol {
  // 可接受的最低宿主协议版本
  min: number;
  // 可接受的最高宿主协议版本
  max: number;
}

// 模块清单声明的单个文件
export interface LocalLlmModuleFile {
  // 模块根目录内的相对路径
  path: string;
  // 文件内容的 sha256（64 位小写十六进制）
  sha256: string;
}

// 模块数据目录布局
export interface LocalLlmDataLayout {
  // 模型目录相对路径
  modelsDir: string;
  // 日志目录相对路径
  logsDir: string;
}

// 本地 LLM 模块清单
export interface LocalLlmModuleManifest {
  // 清单类型标识
  kind: typeof LOCAL_LLM_MODULE_KIND;
  // 清单 schema 版本
  schemaVersion: typeof LOCAL_LLM_MODULE_SCHEMA_VERSION;
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 宿主协议兼容范围
  hostProtocol: LocalLlmHostProtocol;
  // 目标平台
  platform: LocalLlmPlatform;
  // 目标 CPU 架构
  arch: LocalLlmArch;
  // 入口文件相对路径，必须出现在 files 中
  entrypoint: string;
  // 模块文件清单
  files: LocalLlmModuleFile[];
  // 数据目录布局
  dataLayout: LocalLlmDataLayout;
}

// 模块清单的分离签名文件内容，签名覆盖清单文件原始字节
export interface LocalLlmManifestSignature {
  // 签名算法
  algorithm: 'ed25519';
  // 验签使用的可信公钥标识
  keyId: string;
  // 对清单原始字节的签名（base64）
  signature: string;
}

// 用户选择的模块来源种类
export type LocalLlmModuleSelectionKind = 'folder' | 'file' | 'manifest';

// 用户选择的模块来源；path 为宿主机绝对路径，仅存在于主进程
export type LocalLlmModuleSelection =
  | { kind: 'folder'; path: string }
  | { kind: 'file'; path: string }
  | { kind: 'manifest'; path: string };

// 宿主机平台与协议信息，用于校验模块兼容性
export interface LocalLlmHostProfile {
  // 宿主支持的引擎协议版本
  protocolVersion: number;
  // 宿主平台
  platform: LocalLlmPlatform;
  // 宿主 CPU 架构
  arch: LocalLlmArch;
}

// 已解析并校验的本地 LLM 模块，仅存在于主进程
export interface ResolvedLocalLlmModule {
  // 用户选择的来源
  selection: LocalLlmModuleSelection;
  // 模块根目录绝对路径
  moduleRoot: string;
  // 清单文件绝对路径
  manifestPath: string;
  // 清单文件原始字节的 sha256
  manifestSha256: string;
  // 已校验的清单对象
  manifest: LocalLlmModuleManifest;
  // 入口文件绝对路径
  entrypointPath: string;
  // 验签使用的可信公钥标识
  keyId: string;
}

// 可进入前端视图模型的模块摘要，不包含宿主机路径
export interface LocalLlmModuleSummary {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
  // 目标平台
  platform: LocalLlmPlatform;
  // 目标 CPU 架构
  arch: LocalLlmArch;
  // 宿主协议兼容范围
  hostProtocol: LocalLlmHostProtocol;
}

// 诊断详情中允许出现的 JSON 值
export type LocalLlmDiagnosticValue =
  | string
  | number
  | boolean
  | null
  | LocalLlmDiagnosticValue[]
  | LocalLlmDiagnosticDetail;

// 仅用于开发者日志的结构化诊断详情，key 受契约正则约束
export interface LocalLlmDiagnosticDetail {
  // 每个 key 都必须是安全的小写下划线命名
  [key: string]: LocalLlmDiagnosticValue;
}

// 稳定故障对象，detail 只允许写入开发者日志
export interface LocalLlmFault {
  // 稳定故障码
  code: LocalLlmFaultCode;
  // 结构化诊断详情；没有时为 null
  detail: LocalLlmDiagnosticDetail | null;
}

// 通用结果约定，用于主进程内部传递成功值或稳定故障
export type LocalLlmResult<T> =
  | { ok: true; value: T }
  | { ok: false; fault: LocalLlmFault };

// 引擎失败响应的统一信封
export interface LocalLlmErrorEnvelope {
  // 失败标记
  ok: false;
  // 稳定故障
  fault: LocalLlmFault;
}

// 引擎启动后在标准输出打印的单行握手 JSON
export interface LocalLlmHandshake {
  // 引擎协议版本，当前固定为 1
  protocolVersion: typeof LOCAL_LLM_PROTOCOL_VERSION;
  // 引擎监听的随机回环端口
  port: number;
  // 引擎模块版本
  moduleVersion: string;
}

// 健康响应中的能力摘要
export interface LocalLlmHealthCapabilitiesSummary {
  // 可用后端类型，至少一项
  backends: LocalLlmBackendKind[];
  // 引擎特性，至少一项
  features: LocalLlmHealthFeature[];
  // 当前可见模型数量
  modelCount: number;
}

// 健康检查成功值
export interface LocalLlmHealthResponse {
  // 引擎协议版本
  protocolVersion: typeof LOCAL_LLM_PROTOCOL_VERSION;
  // 引擎模块版本
  moduleVersion: string;
  // 是否已完成初始化并可接收请求
  ready: boolean;
  // 能力摘要
  capabilitiesSummary: LocalLlmHealthCapabilitiesSummary;
}

// 显卡硬件信息
export interface LocalLlmGpuInfo {
  // 显卡序号
  index: number;
  // 显卡名称
  name: string;
  // 显卡厂商
  vendor: LocalLlmGpuVendor;
  // 显存总字节数
  memoryBytes: number;
  // 可用的推理后端
  backend: LocalLlmBackendKind;
}

// 硬件信息
export interface LocalLlmHardwareInfo {
  // 引擎运行平台
  platform: LocalLlmPlatform;
  // 引擎 CPU 架构
  arch: LocalLlmArch;
  // CPU 型号
  cpuModel: string;
  // 逻辑核心数
  logicalCores: number;
  // 物理内存总字节数
  totalMemoryBytes: number;
  // 可用物理内存字节数
  availableMemoryBytes: number;
  // 显卡列表，无显卡时为空数组
  gpus: LocalLlmGpuInfo[];
}

// 单个推理后端的能力
export interface LocalLlmBackendInfo {
  // 后端类型
  kind: LocalLlmBackendKind;
  // 当前是否可用
  available: boolean;
  // 可用设备数量
  deviceCount: number;
  // 后端版本；未知时为 null
  version: string | null;
}

// 模型能力开关
export interface LocalLlmModelCapabilities {
  // 是否支持纯文本推理
  text: boolean;
  // 是否支持视觉输入
  vision: boolean;
  // 是否支持工具调用
  toolCalling: boolean;
  // 是否支持流式输出
  streaming: boolean;
  // 是否支持推理内容输出
  reasoning: boolean;
  // 是否支持草稿模型投机解码
  speculativeDecoding: boolean;
  // 是否支持 LoRA 适配器
  lora: boolean;
}

// 高级加载参数支持情况
export interface LocalLlmAdvancedParameterSupport {
  // 是否支持上下文长度
  contextSize: boolean;
  // 是否支持 GPU 分层
  gpuLayers: boolean;
  // 是否支持线程数
  threads: boolean;
  // 是否支持批次大小
  batchSize: boolean;
  // 是否支持微批次大小
  ubatchSize: boolean;
  // 是否支持 Flash Attention
  flashAttention: boolean;
  // 是否支持键值缓存量化
  kvCacheQuantization: boolean;
  // 是否支持内存映射
  mmap: boolean;
  // 是否支持 RoPE 缩放
  ropeScaling: boolean;
  // 是否支持张量切分
  tensorSplit: boolean;
  // 是否支持 LoRA
  lora: boolean;
  // 是否支持视觉投影器开关
  visionProjector: boolean;
  // 是否支持草稿模型投机解码
  speculativeDecoding: boolean;
  // 是否支持 MoE 专家 CPU 卸载
  moeOffload: boolean;
  // 是否支持内存锁定
  mlock: boolean;
  // 是否支持自定义聊天模板
  chatTemplate: boolean;
  // 是否支持额外引擎参数
  extraArgs: boolean;
  // 是否支持思考模式设置
  thinking: boolean;
}

// 能力查询成功值
export interface LocalLlmCapabilitiesResponse {
  // 引擎协议版本
  protocolVersion: typeof LOCAL_LLM_PROTOCOL_VERSION;
  // 引擎模块版本
  moduleVersion: string;
  // 硬件信息
  hardware: LocalLlmHardwareInfo;
  // 后端信息，至少一项
  backends: LocalLlmBackendInfo[];
  // 模型能力
  modelCapabilities: LocalLlmModelCapabilities;
  // 高级参数支持情况
  advancedParameters: LocalLlmAdvancedParameterSupport;
}

// 模型配对资源
export interface LocalLlmModelResource {
  // 相对模型目录的安全文件路径
  file: string;
  // 文件字节数；未知时为 null
  sizeBytes: number | null;
  // GGUF 架构；未知时为缺省
  architecture?: string | null;
  // LoRA alpha；未知时为缺省
  loraAlpha?: number | null;
  // LoRA 基础模型名；未知时为缺省
  baseModel?: string | null;
}

// 单个模型的配对资源集合
export interface LocalLlmModelPairing {
  // 主权重，必有
  primary: LocalLlmModelResource;
  // 视觉投影器；无则为 null
  mmproj: LocalLlmModelResource | null;
  // 草稿模型；无则为 null
  draft: LocalLlmModelResource | null;
  // LoRA 适配器列表，无则为空数组
  lora: LocalLlmModelResource[];
}

// 扫描得到的单个模型记录
export interface LocalLlmModelRecord {
  // 引擎内模型唯一标识
  id: string;
  // 展示名称
  displayName: string;
  // 模型系列；未知时为 null
  family: string | null;
  // 模型结构标识；未知时为 null
  architecture: string | null;
  // 量化方式；未知时为 null
  quantization: string | null;
  // 参数量；未知时为 null
  parameterCount: number | null;
  // 上下文长度；未知时为 null
  contextLength: number | null;
  // 主权重字节数
  sizeBytes: number;
  // 模型能力
  capabilities: LocalLlmModelCapabilities;
  // 配对资源
  pairing: LocalLlmModelPairing;
  // 当前是否可加载
  loadable: boolean;
  // 预计显存占用字节数；未知时为 null
  estimatedMemoryBytes: number | null;
  // 不可加载时的稳定原因码；可加载时为 null
  unavailableReason: LocalLlmFaultCode | null;
}

// 模型列表查询成功值
export interface LocalLlmModelsResponse {
  // 引擎协议版本
  protocolVersion: typeof LOCAL_LLM_PROTOCOL_VERSION;
  // 最近一次扫描时间（ISO-8601 字符串）
  scannedAt: string;
  // 模型记录列表，可以为空
  models: LocalLlmModelRecord[];
}

// 重新扫描模型目录的请求体
export interface LocalLlmScanRequest {
  // 是否忽略缓存强制重扫，缺省为 false
  force?: boolean;
}

// 加载预设中的单个 LoRA 选择
export interface LocalLlmLoraSelection {
  // 配对资源中声明的相对文件路径
  file: string;
  // 适配器缩放系数，缺省由引擎决定
  scale?: number;
}

// 模型加载预设，未提供的字段由引擎使用默认值
export interface LocalLlmLoadPreset {
  // 推理后端
  backend?: LocalLlmBackendKind;
  // 上下文长度
  contextSize?: number;
  // GPU 分层数，0 表示纯 CPU
  gpuLayers?: number;
  // 线程数
  threads?: number;
  // 批次大小
  batchSize?: number;
  // 微批次大小
  ubatchSize?: number;
  // 是否启用 Flash Attention
  flashAttention?: boolean;
  // 键值缓存量化类型
  kvCacheType?: LocalLlmKvCacheType;
  // K 缓存量化类型（覆盖 kvCacheType）
  kvCacheTypeK?: LocalLlmKvCacheType;
  // V 缓存量化类型（覆盖 kvCacheType）
  kvCacheTypeV?: LocalLlmKvCacheType;
  // 是否启用内存映射
  mmap?: boolean;
  // 随机种子
  seed?: number;
  // 并行槽位数
  parallel?: number;
  // 多显卡张量切分比例
  tensorSplit?: number[];
  // 主显卡序号
  mainGpu?: number;
  // 使用的专家数量
  numExpertsUsed?: number;
  // RoPE 频率基数
  ropeFrequencyBase?: number;
  // RoPE 频率缩放系数
  ropeFrequencyScale?: number;
  // LoRA 适配器选择
  lora?: LocalLlmLoraSelection[];
  // 空闲卸载阈值（毫秒）
  idleTimeoutMs?: number;
  // 首次请求就绪等待阈值（毫秒），不得低于 LOCAL_LLM_MIN_READINESS_TIMEOUT_MS
  readinessTimeoutMs?: number;
  // 是否启用视觉投影器；未提供时由引擎按配对自动决定
  useMmproj?: boolean;
  // 是否把视觉投影器留在 CPU
  mmprojOnCpu?: boolean;
  // 是否启用草稿模型投机解码
  useDraft?: boolean;
  // 草稿解码类型
  draftKind?: LocalLlmDraftKind;
  // 每步草稿 token 数
  draftTokens?: number;
  // 最少草稿 token 数
  draftMinTokens?: number;
  // 草稿最低接受概率
  draftPMin?: number;
  // 草稿采样方式
  draftSampling?: LocalLlmDraftSampling;
  // 草稿模型放置位置
  draftGpu?: LocalLlmDraftGpu;
  // 草稿 K 缓存量化
  draftCacheTypeK?: LocalLlmKvCacheType;
  // 草稿 V 缓存量化
  draftCacheTypeV?: LocalLlmKvCacheType;
  // MoE 专家卸载模式
  cpuMoeMode?: LocalLlmCpuMoeMode;
  // 前 N 层专家放在 CPU；仅 custom 模式生效
  cpuMoeLayers?: number;
  // 是否锁定内存
  mlock?: boolean;
  // 自定义聊天模板
  chatTemplate?: string;
  // 额外传给 llama-server 的参数
  extraArgs?: string[];
  // 思考模式
  thinking?: LocalLlmThinkingMode;
  // 思考强度（模板支持时生效）
  reasoningEffort?: string;
  // 是否启用 n-gram 重复文本加速（llama.cpp 的 ngram-simple）
  ngramSimple?: boolean;
}

// 创建或复用模型实例的请求体
export interface LocalLlmLoadRequest {
  // 要加载的模型 ID
  modelId: string;
  // 加载预设
  preset: LocalLlmLoadPreset;
}

// 模型加载进度
export interface LocalLlmLoadProgress {
  // 当前阶段
  phase: LocalLlmLoadPhase;
  // 进度百分比 0-100；无法估计时为 null
  percent: number | null;
}

// 引擎返回的模型实例信息
export interface LocalLlmInstanceInfo {
  // 实例唯一标识
  id: string;
  // 关联的模型 ID
  modelId: string;
  // 实例状态
  state: LocalLlmInstanceState;
  // 实际使用的后端；未确定时为 null
  backend: LocalLlmBackendKind | null;
  // 当前生效的加载预设
  preset: LocalLlmLoadPreset;
  // 正在处理的请求数
  activeRequests: number;
  // 排队等待的请求数
  queuedRequests: number;
  // 加载进度；不在加载时为 null
  progress: LocalLlmLoadProgress | null;
  // 加载完成时间（ISO-8601 字符串）；未加载时为 null
  loadedAt: string | null;
  // 最近一次使用时间（ISO-8601 字符串）；未使用过时为 null
  lastUsedAt: string | null;
  // 最近一次故障；正常时为 null
  fault: LocalLlmFault | null;
}

// 加载实例的响应成功值
export interface LocalLlmLoadResponse {
  // 创建或复用后的实例信息
  instance: LocalLlmInstanceInfo;
}

// 按加载预设估算显存/内存占用的响应
export interface LocalLlmEstimateResponse {
  // 预计使用的推理后端
  backend: LocalLlmBackendKind;
  // 显存与系统内存合计
  totalBytes: number;
  // 预计显存占用
  vramBytes: number;
  // 预计系统内存占用
  ramBytes: number;
  // 当前后端的内存预算
  memoryBudgetBytes: number;
  // 是否放得下
  fits: boolean;
}

// 卸载实例的请求体
export interface LocalLlmUnloadRequest {
  // 是否在存在活跃租约时仍请求卸载；缺省为 false
  force?: boolean;
}

// 卸载实例的响应成功值
export interface LocalLlmUnloadResponse {
  // 实例 ID
  instanceId: string;
  // 卸载后的实例状态
  state: LocalLlmInstanceState;
}

// 实例列表查询成功值
export interface LocalLlmInstancesResponse {
  // 当前实例列表，可以为空
  instances: LocalLlmInstanceInfo[];
}

// 对话消息中的图片地址
export interface LocalLlmChatImageUrl {
  // 图片地址，支持 data URL 或 http(s) URL
  url: string;
  // 图片细节级别
  detail?: 'auto' | 'low' | 'high';
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 对话消息中的内容片段
export interface LocalLlmChatContentPart {
  // 片段类型，例如 text、image_url
  type: string;
  // 文本片段内容
  text?: string;
  // 图片片段内容
  image_url?: LocalLlmChatImageUrl;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 工具调用的函数内容
export interface LocalLlmToolCallFunction {
  // 函数名
  name: string;
  // 函数参数 JSON 字符串
  arguments: string;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 对话消息中的工具调用
export interface LocalLlmToolCall {
  // 工具调用 ID
  id: string;
  // 调用类型
  type: 'function';
  // 函数调用内容
  function: LocalLlmToolCallFunction;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 请求中可声明的工具
export interface LocalLlmToolDefinition {
  // 工具类型
  type: 'function';
  // 工具函数描述
  function: {
    // 函数名
    name: string;
    // 函数说明
    description?: string;
    // JSON Schema 形式的参数说明
    parameters?: Record<string, unknown>;
    // 允许透传其他扩展字段
    [key: string]: unknown;
  };
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 工具选择策略
export type LocalLlmChatToolChoice =
  | 'none'
  | 'auto'
  | 'required'
  | {
      // 指定函数名时的类型
      type: 'function';
      // 指定函数
      function: {
        // 函数名
        name: string;
      };
    };

// 对话消息
export interface LocalLlmChatMessage {
  // 消息角色
  role: LocalLlmChatRole;
  // 消息内容；允许字符串、内容片段数组或空
  content?: string | LocalLlmChatContentPart[] | null;
  // 可选的发送者名称
  name?: string;
  // 助手消息携带的工具调用
  tool_calls?: LocalLlmToolCall[];
  // 工具消息关联的调用 ID
  tool_call_id?: string;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 流式选项
export interface LocalLlmChatStreamOptions {
  // 是否在最后一个分片返回用量
  include_usage?: boolean;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// OpenAI 兼容的对话请求
export interface LocalLlmChatRequest {
  // 引擎内模型 ID
  model: string;
  // 消息列表，至少一条
  messages: LocalLlmChatMessage[];
  // 是否流式返回
  stream?: boolean;
  // 采样温度
  temperature?: number;
  // 核采样阈值
  top_p?: number;
  // 最大输出 token 数
  max_tokens?: number;
  // 最大输出 token 数的新字段名
  max_completion_tokens?: number;
  // 停止序列
  stop?: string | string[];
  // 随机种子
  seed?: number;
  // 重复惩罚
  presence_penalty?: number;
  // 频率惩罚
  frequency_penalty?: number;
  // 生成候选数量
  n?: number;
  // 可用工具
  tools?: LocalLlmToolDefinition[];
  // 工具选择策略
  tool_choice?: LocalLlmChatToolChoice;
  // 推理力度
  reasoning_effort?: 'low' | 'medium' | 'high';
  // 流式选项
  stream_options?: LocalLlmChatStreamOptions;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 对话响应的 token 用量
export interface LocalLlmUsage {
  // 输入 token 数
  prompt_tokens: number;
  // 输出 token 数
  completion_tokens: number;
  // 总 token 数
  total_tokens: number;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 非流式对话响应的助手消息
export interface LocalLlmChatResponseMessage {
  // 助手角色
  role: 'assistant';
  // 文本内容
  content: string | null;
  // 拒绝说明
  refusal?: string | null;
  // 工具调用
  tool_calls?: LocalLlmToolCall[];
  // 推理内容
  reasoning_content?: string | null;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 非流式对话响应的候选
export interface LocalLlmChatChoice {
  // 候选序号
  index: number;
  // 助手消息
  message: LocalLlmChatResponseMessage;
  // 结束原因
  finish_reason: LocalLlmChatFinishReason | null;
  // 对数概率；允许透传
  logprobs?: unknown;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// OpenAI 兼容的非流式对话响应
export interface LocalLlmChatCompletion {
  // 补全 ID
  id: string;
  // 对象类型
  object: 'chat.completion';
  // 创建时间（Unix 秒）
  created: number;
  // 模型 ID
  model: string;
  // 候选列表
  choices: LocalLlmChatChoice[];
  // token 用量
  usage?: LocalLlmUsage;
  // 系统指纹
  system_fingerprint?: string;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 流式工具调用增量中的函数
export interface LocalLlmChatDeltaToolCallFunction {
  // 函数名增量
  name?: string;
  // 参数增量
  arguments?: string;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 流式工具调用增量
export interface LocalLlmChatDeltaToolCall {
  // 工具调用序号
  index: number;
  // 工具调用 ID
  id?: string;
  // 调用类型
  type?: 'function';
  // 函数调用增量
  function?: LocalLlmChatDeltaToolCallFunction;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 流式响应中的消息增量
export interface LocalLlmChatDelta {
  // 助手角色（通常只在首个分片出现）
  role?: 'assistant';
  // 文本增量
  content?: string | null;
  // 推理内容增量
  reasoning_content?: string | null;
  // 工具调用增量
  tool_calls?: LocalLlmChatDeltaToolCall[];
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 流式响应的候选增量
export interface LocalLlmChatChunkChoice {
  // 候选序号
  index: number;
  // 消息增量
  delta: LocalLlmChatDelta;
  // 结束原因
  finish_reason: LocalLlmChatFinishReason | null;
  // 对数概率；允许透传
  logprobs?: unknown;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// OpenAI 兼容的流式对话分片
export interface LocalLlmChatCompletionChunk {
  // 补全 ID
  id: string;
  // 对象类型
  object: 'chat.completion.chunk';
  // 创建时间（Unix 秒）
  created: number;
  // 模型 ID
  model: string;
  // 候选增量列表
  choices: LocalLlmChatChunkChoice[];
  // token 用量；允许为 null
  usage?: LocalLlmUsage | null;
  // 系统指纹
  system_fingerprint?: string;
  // 允许透传其他扩展字段
  [key: string]: unknown;
}

// 前端模型库使用的模型摘要
export interface LocalLlmModelSummary {
  // 模型 ID
  id: string;
  // 展示名称
  displayName: string;
  // 模型系列
  family: string | null;
  // 量化方式
  quantization: string | null;
  // 参数量
  parameterCount: number | null;
  // 上下文长度
  contextLength: number | null;
  // 主权重字节数
  sizeBytes: number;
  // 模型能力
  capabilities: LocalLlmModelCapabilities;
  // 配对资源摘要
  resources: {
    // 是否存在主权重
    hasPrimary: boolean;
    // 主权重文件相对路径；旧快照可能缺省
    primaryFile?: string | null;
    // 是否存在视觉投影器
    hasMmproj: boolean;
    // 是否存在草稿模型
    hasDraft: boolean;
    // LoRA 数量
    loraCount: number;
    // 视觉投影器文件相对路径；无或无旧数据时为 null / 缺省
    mmprojFile?: string | null;
    // 草稿模型文件相对路径；无或无旧数据时为 null / 缺省
    draftFile?: string | null;
    // LoRA 文件相对路径列表；无或无旧数据时缺省
    loraFiles?: string[];
    // LoRA 元数据列表；无旧数据时缺省
    loraDetails?: Array<{
      file: string;
      architecture: string | null;
      loraAlpha: number | null;
      baseModel: string | null;
    }>;
  };
  // 预计显存占用字节数
  estimatedMemoryBytes: number | null;
  // 是否可加载
  loadable: boolean;
  // 当前关联实例 ID；无实例时为 null
  instanceId: string | null;
  // 当前关联实例状态；无实例时为 null
  instanceState: LocalLlmInstanceState | null;
}

// 前端使用的实例摘要
export interface LocalLlmInstanceSnapshot {
  // 实例 ID
  id: string;
  // 模型 ID
  modelId: string;
  // 实例状态
  state: LocalLlmInstanceState;
  // 推理后端
  backend: LocalLlmBackendKind | null;
  // 加载进度
  progress: LocalLlmLoadProgress | null;
  // 活跃请求数
  activeRequests: number;
  // 排队请求数
  queuedRequests: number;
  // 加载完成时间
  loadedAt: string | null;
  // 最近使用时间
  lastUsedAt: string | null;
  // 当前是否可安全卸载
  canUnload: boolean;
}

// 前端派生操作状态，用于展示加载、扫描、下载等进度
export interface LocalLlmActivity {
  // 操作类型
  kind: LocalLlmActivityKind;
  // 关联的模型或实例 ID，无则 null
  targetId: string | null;
  // 进度百分比 0-100，无法估计时为 null
  percent: number | null;
}

// 主进程推送、渲染层消费的本地 LLM 派生视图模型；页面不得持有权威运行状态
export interface LocalLlmSnapshot {
  // 快照版本号，单调递增
  revision: number;
  // 快照生成时间（ISO-8601 字符串）
  updatedAt: string;
  // 管理器状态
  managerState: LocalLlmManagerState;
  // 是否已配置有效模块
  configured: boolean;
  // 模块摘要；未配置时为 null
  module: LocalLlmModuleSummary | null;
  // 硬件与能力；未就绪时为 null
  capabilities: LocalLlmCapabilitiesResponse | null;
  // 模型摘要列表
  models: LocalLlmModelSummary[];
  // 实例摘要列表
  instances: LocalLlmInstanceSnapshot[];
  // 当前进行中的派生操作
  activities: LocalLlmActivity[];
  // 唯一用户提示；非 null 时恒等于统一不可用文案
  userMessage: LocalLlmUnavailableMessage | null;
  // 当前是否允许触发模块选择
  canSelectModule: boolean;
  // 当前是否允许触发模型扫描
  canScanModels: boolean;
}

// 模块选择对话框的返回结果，null 表示用户取消
export type LocalLlmModulePickResult = LocalLlmModuleSelection | null;

// 保存模块选择的管理接口请求体
export interface LocalLlmSelectModuleRequest {
  // 用户选择的模块来源
  selection: LocalLlmModuleSelection;
}

// 管理界面请求加载实例的请求体
export interface LocalLlmLoadInstanceRequest {
  // 要加载的模型 ID
  modelId: string;
  // 加载预设
  preset: LocalLlmLoadPreset;
}

// 管理界面请求卸载实例的请求体
export interface LocalLlmUnloadInstanceRequest {
  // 要卸载的实例 ID
  instanceId: string;
  // 是否在存在活跃请求时仍请求卸载
  force?: boolean;
}

// 引擎 HTTP v1 的端点路径常量
export const LOCAL_LLM_ENDPOINTS = {
  // 健康检查
  health: '/v1/health',
  // 能力查询
  capabilities: '/v1/capabilities',
  // 模型列表
  models: '/v1/models',
  // 重新扫描模型目录
  modelsScan: '/v1/models/scan',
  // 按加载预设估算显存/内存占用
  modelsEstimate: '/v1/models/estimate',
  // 实例列表，供主进程生成快照
  instances: '/v1/instances',
  // 创建或复用实例
  instancesLoad: '/v1/instances/load',
  // 卸载实例的路径模板
  instancesUnload: '/v1/instances/{id}/unload',
  // OpenAI 兼容对话入口
  chatCompletions: '/v1/chat/completions',
} as const;

// 引擎 HTTP 端点路径类型
export type LocalLlmEndpoint = (typeof LOCAL_LLM_ENDPOINTS)[keyof typeof LOCAL_LLM_ENDPOINTS];

// 卸载实例路径模板中的占位符
export const LOCAL_LLM_INSTANCE_ID_PLACEHOLDER = '{id}';

// 主进程与渲染层之间的 IPC 通道名
export const LOCAL_LLM_IPC_CHANNELS = {
  // 渲染层订阅状态推送
  subscribe: 'local-llm:subscribe',
  // 渲染层退订状态推送
  unsubscribe: 'local-llm:unsubscribe',
  // 渲染层主动拉取一次完整快照
  snapshotRequest: 'local-llm:snapshot:request',
  // 主进程向订阅窗口推送快照
  snapshotChanged: 'local-llm:snapshot:changed',
  // 打开模块文件夹选择对话框
  pickModuleFolder: 'local-llm:module:pick-folder',
  // 打开模块文件选择对话框
  pickModuleFile: 'local-llm:module:pick-file',
  // 打开数据集输入文件选择对话框（读取文本）
  pickDatasetInput: 'local-llm:dataset:pick-input',
} as const;

// IPC 通道名类型
export type LocalLlmIpcChannel = (typeof LOCAL_LLM_IPC_CHANNELS)[keyof typeof LOCAL_LLM_IPC_CHANNELS];

// nodeServer 管理接口的逻辑路由名与路径，实际枚举接线由宿主完成
export const LOCAL_LLM_MANAGEMENT_ROUTES = {
  // 读取当前派生快照
  snapshot: { name: 'LocalLlmSnapshot', path: '/local-llm/snapshot' },
  // 保存模块选择并触发校验
  selectModule: { name: 'LocalLlmModuleSelect', path: '/local-llm/module/select' },
  // 清除当前模块配置
  clearModule: { name: 'LocalLlmModuleClear', path: '/local-llm/module/clear' },
  // 重新扫描模型目录
  scanModels: { name: 'LocalLlmModelsScan', path: '/local-llm/models/scan' },
  // 按加载预设估算显存/内存占用
  estimateMemory: { name: 'LocalLlmModelsEstimate', path: '/local-llm/models/estimate' },
  // 请求加载模型
  loadInstance: { name: 'LocalLlmInstanceLoad', path: '/local-llm/instances/load' },
  // 请求卸载实例
  unloadInstance: { name: 'LocalLlmInstanceUnload', path: '/local-llm/instances/unload' },
  // 读取受信分发清单中的可安装模块版本
  listDistribution: { name: 'LocalLlmDistributionList', path: '/local-llm/module/distribution' },
  // 请求安装受信分发清单中的模块并激活
  installModule: { name: 'LocalLlmModuleInstall', path: '/local-llm/module/install' },
  // 读取最近修改的模块日志尾部
  logTail: { name: 'LocalLlmLogTail', path: '/local-llm/logs/tail' },
  // 读取本地网关最近请求用量
  gatewayRequestLog: {
    name: 'LocalLlmGatewayRequestLog',
    path: '/local-llm/gateway-requests',
  },
  // 搜索 Hugging Face 上的 GGUF 仓库
  discoverModels: { name: 'LocalLlmDiscoverModels', path: '/local-llm/discover/search' },
  // 读取 Hugging Face 仓库的 GGUF 文件详情
  discoverFiles: { name: 'LocalLlmDiscoverFiles', path: '/local-llm/discover/files' },
  modelscopeSearch: { name: 'LocalLlmModelScopeSearch', path: '/local-llm/modelscope/search' },
  modelscopeFiles: { name: 'LocalLlmModelScopeFiles', path: '/local-llm/modelscope/files' },
  modelsImport: { name: 'LocalLlmModelsImport', path: '/local-llm/models/import' },
  monitorSample: { name: 'LocalLlmMonitorSample', path: '/local-llm/metrics/sample' },
  diagnoseLastFault: { name: 'LocalLlmDiagnoseLastFault', path: '/local-llm/diagnose/last-fault' },
  discoverResolve: { name: 'LocalLlmDiscoverResolve', path: '/local-llm/discover/resolve' },
  visionResolveRepo: { name: 'LocalLlmVisionResolveRepo', path: '/local-llm/vision/resolve-repo' },
  visionPickMedia: { name: 'LocalLlmVisionPickMedia', path: '/local-llm/vision/pick-media' },
  visionExtractFrames: { name: 'LocalLlmVisionExtractFrames', path: '/local-llm/vision/extract-frames' },
  visionChat: { name: 'LocalLlmVisionChat', path: '/local-llm/vision/chat' },
  visionGatewayStatus: { name: 'LocalLlmVisionGatewayStatus', path: '/local-llm/vision/gateway-status' },
  visionGatewayStart: { name: 'LocalLlmVisionGatewayStart', path: '/local-llm/vision/gateway-start' },
  visionGatewayStop: { name: 'LocalLlmVisionGatewayStop', path: '/local-llm/vision/gateway-stop' },
  visionSkillInstall: { name: 'LocalLlmVisionSkillInstall', path: '/local-llm/vision/skill-install' },
  documentPickText: { name: 'LocalLlmDocumentPickText', path: '/local-llm/document/pick-text' },
  visionClientConfigInstall: { name: 'LocalLlmVisionClientConfigInstall', path: '/local-llm/vision/client-config-install' },
  // 开始下载 Hugging Face 仓库中的 GGUF 文件
  downloadDiscoverFile: { name: 'LocalLlmDiscoverDownload', path: '/local-llm/discover/download' },
  // 网络源可达性与延迟体检
  networkProbe: { name: 'LocalLlmNetworkProbe', path: '/local-llm/network/probe' },
  // 读取或设置模型下载源优先顺序（order 缺省只读取）
  networkOrder: { name: 'LocalLlmNetworkOrder', path: '/local-llm/network/order' },
  // 扫描模型目录中的下载残留与备份文件
  cacheScan: { name: 'LocalLlmCacheScan', path: '/local-llm/cache/scan' },
  // 清理确认后的残留文件
  cacheClean: { name: 'LocalLlmCacheClean', path: '/local-llm/cache/clean' },
  // 查询 Discover 下载任务状态
  downloadDiscoverStatus: {
    name: 'LocalLlmDiscoverDownloadStatus',
    path: '/local-llm/discover/download/status',
  },
  // 取消 Discover 下载任务
  cancelDiscoverDownload: {
    name: 'LocalLlmDiscoverDownloadCancel',
    path: '/local-llm/discover/download/cancel',
  },
  listModelDownloads: { name: 'LocalLlmDownloadsList', path: '/local-llm/downloads/list' },
  pauseModelDownload: { name: 'LocalLlmDownloadsPause', path: '/local-llm/downloads/pause' },
  resumeModelDownload: { name: 'LocalLlmDownloadsResume', path: '/local-llm/downloads/resume' },
  // 检查已下载 Hugging Face 模型的更新
  checkModelUpdates: {
    name: 'LocalLlmDiscoverModelUpdates',
    path: '/local-llm/discover/updates',
  },
  // 对已加载本地模型跑一次简短速度测试
  benchmark: { name: 'LocalLlmBenchmark', path: '/local-llm/benchmark' },
  // 自动查找当前预算下可放下的最大 GPU 层数
  autoGpuLayers: {
    name: 'LocalLlmAutoGpuLayers',
    path: '/local-llm/models/auto-gpu-layers',
  },
  // 开始 GGUF 量化任务
  quantizeModel: { name: 'LocalLlmQuantize', path: '/local-llm/quantize' },
  // 查询 GGUF 量化任务状态
  quantizeStatus: { name: 'LocalLlmQuantizeStatus', path: '/local-llm/quantize/status' },
  // 取消 GGUF 量化任务
  cancelQuantize: { name: 'LocalLlmQuantizeCancel', path: '/local-llm/quantize/cancel' },
  // 从文本生成 imatrix
  generateImatrix: { name: 'LocalLlmGenerateImatrix', path: '/local-llm/imatrix' },
  // 查询 imatrix 生成任务状态
  imatrixStatus: { name: 'LocalLlmImatrixStatus', path: '/local-llm/imatrix/status' },
  // 取消 imatrix 生成任务
  cancelImatrix: { name: 'LocalLlmImatrixCancel', path: '/local-llm/imatrix/cancel' },
  // 把 Hugging Face 模型目录转换为 GGUF
  convertHfToGguf: { name: 'LocalLlmConvertHfToGguf', path: '/local-llm/convert' },
  // 查询 HF 转 GGUF 任务状态
  convertHfStatus: { name: 'LocalLlmConvertHfStatus', path: '/local-llm/convert/status' },
  // 取消 HF 转 GGUF 任务
  cancelHfConvert: { name: 'LocalLlmConvertHfCancel', path: '/local-llm/convert/cancel' },
  // 读取自定义 llama.cpp 构建目录
  getLlamaBuild: { name: 'LocalLlmLlamaBuild', path: '/local-llm/llama-build' },
  // 设置或清除自定义 llama.cpp 构建目录
  setLlamaBuild: { name: 'LocalLlmLlamaBuildSet', path: '/local-llm/llama-build/set' },
  // 读取某个模型固定的 llama.cpp 构建目录
  getModelBuild: { name: 'LocalLlmModelBuild', path: '/local-llm/model-build' },
  // 设置或清除某个模型固定的 llama.cpp 构建目录
  setModelBuild: { name: 'LocalLlmModelBuildSet', path: '/local-llm/model-build/set' },
  // 把 PEFT LoRA 目录转换为 GGUF 适配器
  convertLoraToGguf: { name: 'LocalLlmConvertLora', path: '/local-llm/lora-convert' },
  // 查询 PEFT LoRA 转换任务状态
  convertLoraStatus: { name: 'LocalLlmConvertLoraStatus', path: '/local-llm/lora-convert/status' },
  // 取消 PEFT LoRA 转换任务
  cancelLoraConvert: { name: 'LocalLlmConvertLoraCancel', path: '/local-llm/lora-convert/cancel' },
  // 读取全部模型的按模式覆盖设置
  getModeDefaults: { name: 'LocalLlmModeDefaults', path: '/local-llm/mode-defaults' },
  // 设置或清除某模型某模式的覆盖设置
  setModeDefaults: { name: 'LocalLlmModeDefaultsSet', path: '/local-llm/mode-defaults/set' },
  // 列出全部冒险
  adventureList: { name: 'LocalLlmAdventureList', path: '/local-llm/adventure/list' },
  // 读取单个冒险
  adventureGet: { name: 'LocalLlmAdventureGet', path: '/local-llm/adventure/get' },
  // 创建冒险
  adventureCreate: { name: 'LocalLlmAdventureCreate', path: '/local-llm/adventure/create' },
  // 更新冒险设置
  adventureUpdateSetup: {
    name: 'LocalLlmAdventureUpdateSetup',
    path: '/local-llm/adventure/update-setup',
  },
  // 设置重新打开的位置
  adventureSetCurrent: {
    name: 'LocalLlmAdventureSetCurrent',
    path: '/local-llm/adventure/set-current',
  },
  // 手工编辑一个段落
  adventureEdit: { name: 'LocalLlmAdventureEdit', path: '/local-llm/adventure/edit' },
  // 删除一个冒险
  adventureDelete: { name: 'LocalLlmAdventureDelete', path: '/local-llm/adventure/delete' },
  // 删除段落分支
  adventureDeleteBranch: {
    name: 'LocalLlmAdventureDeleteBranch',
    path: '/local-llm/adventure/delete-branch',
  },
  // 开始写新段落
  adventurePlay: { name: 'LocalLlmAdventurePlay', path: '/local-llm/adventure/play' },
  // 重试段落或选项
  adventureRetry: { name: 'LocalLlmAdventureRetry', path: '/local-llm/adventure/retry' },
  // 列出冒险任务
  adventureJobs: { name: 'LocalLlmAdventureJobs', path: '/local-llm/adventure/jobs' },
  // 中止任务
  adventureAbort: { name: 'LocalLlmAdventureAbort', path: '/local-llm/adventure/abort' },
  // 忘掉任务
  adventureDismiss: { name: 'LocalLlmAdventureDismiss', path: '/local-llm/adventure/dismiss' },
  // 读取预设开局
  adventureStarters: { name: 'LocalLlmAdventureStarters', path: '/local-llm/adventure/starters' },
  // 读取可用模型列表
  adventureModels: { name: 'LocalLlmAdventureModels', path: '/local-llm/adventure/models' },
  // 导出 Markdown
  adventureExport: { name: 'LocalLlmAdventureExport', path: '/local-llm/adventure/export' },
  // 检查 llama.cpp 构建更新
  buildUpdateCheck: {
    name: 'LocalLlmBuildUpdateCheck',
    path: '/local-llm/build-update/check',
  },
  // 查询构建更新状态
  buildUpdateStatus: {
    name: 'LocalLlmBuildUpdateStatus',
    path: '/local-llm/build-update/status',
  },
  // 开始构建更新
  buildUpdateStart: {
    name: 'LocalLlmBuildUpdateStart',
    path: '/local-llm/build-update/start',
  },
  // 取消构建更新
  buildUpdateCancel: {
    name: 'LocalLlmBuildUpdateCancel',
    path: '/local-llm/build-update/cancel',
  },
  // 切换到已就绪的构建
  buildUpdateSwitch: {
    name: 'LocalLlmBuildUpdateSwitch',
    path: '/local-llm/build-update/switch',
  },
  // 列出可清理的旧构建
  buildUpdateCleanupList: {
    name: 'LocalLlmBuildUpdateCleanupList',
    path: '/local-llm/build-update/cleanup-list',
  },
  // 清理旧构建
  buildUpdateCleanup: {
    name: 'LocalLlmBuildUpdateCleanup',
    path: '/local-llm/build-update/cleanup',
  },
  // 列出写作项目
  writingList: { name: 'LocalLlmWritingList', path: '/local-llm/writing/list' },
  // 读取写作项目
  writingGet: { name: 'LocalLlmWritingGet', path: '/local-llm/writing/get' },
  // 创建写作项目
  writingCreate: { name: 'LocalLlmWritingCreate', path: '/local-llm/writing/create' },
  // 更新写作项目
  writingUpdate: { name: 'LocalLlmWritingUpdate', path: '/local-llm/writing/update' },
  // 保存写作大纲
  writingSaveOutline: { name: 'LocalLlmWritingSaveOutline', path: '/local-llm/writing/save-outline' },
  // 保存场景正文
  writingSaveScene: { name: 'LocalLlmWritingSaveScene', path: '/local-llm/writing/save-scene' },
  // 删除写作项目
  writingDelete: { name: 'LocalLlmWritingDelete', path: '/local-llm/writing/delete' },
  // 开始写作生成
  writingStart: { name: 'LocalLlmWritingStart', path: '/local-llm/writing/start' },
  // 列出写作任务
  writingJobs: { name: 'LocalLlmWritingJobs', path: '/local-llm/writing/jobs' },
  // 中止写作任务
  writingAbort: { name: 'LocalLlmWritingAbort', path: '/local-llm/writing/abort' },
  // 忘掉写作任务
  writingDismiss: { name: 'LocalLlmWritingDismiss', path: '/local-llm/writing/dismiss' },
  // 列出写作设定集条目
  writingBibleList: { name: 'LocalLlmWritingBibleList', path: '/local-llm/writing/bible-list' },
  // 新建写作设定集条目
  writingBibleCreate: {
    name: 'LocalLlmWritingBibleCreate',
    path: '/local-llm/writing/bible-create',
  },
  // 保存写作设定集条目
  writingBibleSave: { name: 'LocalLlmWritingBibleSave', path: '/local-llm/writing/bible-save' },
  // 删除写作设定集条目
  writingBibleDelete: {
    name: 'LocalLlmWritingBibleDelete',
    path: '/local-llm/writing/bible-delete',
  },
  // 列出写作状态事实
  writingStateList: { name: 'LocalLlmWritingStateList', path: '/local-llm/writing/state-list' },
  // 新增写作状态事实
  writingStateAdd: { name: 'LocalLlmWritingStateAdd', path: '/local-llm/writing/state-add' },
  // 结束一条写作状态事实
  writingStateEnd: { name: 'LocalLlmWritingStateEnd', path: '/local-llm/writing/state-end' },
  // 删除写作状态事实
  writingStateDelete: {
    name: 'LocalLlmWritingStateDelete',
    path: '/local-llm/writing/state-delete',
  },
  // 从场景提取状态更新建议
  writingStateUpdateSuggest: {
    name: 'LocalLlmWritingStateUpdateSuggest',
    path: '/local-llm/writing/state-update-suggest',
  },
  // 检查一个写作场景
  writingCheck: { name: 'LocalLlmWritingCheck', path: '/local-llm/writing/check' },
  // 读取写作检查结果
  writingChecks: { name: 'LocalLlmWritingChecks', path: '/local-llm/writing/checks' },
  // 忽略写作检查的一条发现
  writingCheckDismiss: {
    name: 'LocalLlmWritingCheckDismiss',
    path: '/local-llm/writing/check-dismiss',
  },
  // 列出写作场景历史快照
  writingHistoryList: {
    name: 'LocalLlmWritingHistoryList',
    path: '/local-llm/writing/history-list',
  },
  // 读取写作历史快照
  writingHistoryRead: {
    name: 'LocalLlmWritingHistoryRead',
    path: '/local-llm/writing/history-read',
  },
  // 恢复写作历史快照
  writingHistoryRestore: {
    name: 'LocalLlmWritingHistoryRestore',
    path: '/local-llm/writing/history-restore',
  },
  // 读取写作 guided 状态
  writingGuidedGet: { name: 'LocalLlmWritingGuidedGet', path: '/local-llm/writing/guided-get' },
  // 保存写作 guided 状态
  writingGuidedSave: { name: 'LocalLlmWritingGuidedSave', path: '/local-llm/writing/guided-save' },
  // guided 规划章节
  writingGuidedPlanChapters: {
    name: 'LocalLlmWritingGuidedPlanChapters',
    path: '/local-llm/writing/guided-plan-chapters',
  },
  // 幕规划
  writingGuidedPlanActs: {
    name: 'LocalLlmWritingGuidedPlanActs',
    path: '/local-llm/writing/guided-plan-acts',
  },
  // guided 规划场景
  writingGuidedPlanScenes: {
    name: 'LocalLlmWritingGuidedPlanScenes',
    path: '/local-llm/writing/guided-plan-scenes',
  },
  // 列出写作回收站
  writingTrashList: { name: 'LocalLlmWritingTrashList', path: '/local-llm/writing/trash-list' },
  // 从回收站恢复写作项目
  writingTrashRestore: {
    name: 'LocalLlmWritingTrashRestore',
    path: '/local-llm/writing/trash-restore',
  },
  // 彻底删除回收站项目
  writingTrashPurge: { name: 'LocalLlmWritingTrashPurge', path: '/local-llm/writing/trash-purge' },
  // 保存写作风格说明
  writingStyleSave: { name: 'LocalLlmWritingStyleSave', path: '/local-llm/writing/style-save' },
  // 写作角色访谈
  writingInterview: { name: 'LocalLlmWritingInterview', path: '/local-llm/writing/interview' },
  // 导出写作全书
  writingExport: { name: 'LocalLlmWritingExport', path: '/local-llm/writing/export' },
  // 数据集：列表 / 读取 / 新建 / 开始 / 停止 / 评审 / 重试 / 删除 / 导出
  datasetList: { name: 'LocalLlmDatasetList', path: '/local-llm/dataset/list' },
  datasetGet: { name: 'LocalLlmDatasetGet', path: '/local-llm/dataset/get' },
  datasetCreate: { name: 'LocalLlmDatasetCreate', path: '/local-llm/dataset/create' },
  datasetStart: { name: 'LocalLlmDatasetStart', path: '/local-llm/dataset/start' },
  datasetStop: { name: 'LocalLlmDatasetStop', path: '/local-llm/dataset/stop' },
  datasetMark: { name: 'LocalLlmDatasetMark', path: '/local-llm/dataset/mark' },
  datasetRetry: { name: 'LocalLlmDatasetRetry', path: '/local-llm/dataset/retry' },
  datasetDelete: { name: 'LocalLlmDatasetDelete', path: '/local-llm/dataset/delete' },
  datasetExport: { name: 'LocalLlmDatasetExport', path: '/local-llm/dataset/export' },
  // 网页工具设置
  webSettingsGet: { name: 'LocalLlmWebSettingsGet', path: '/local-llm/web/settings-get' },
  webSettingsSave: { name: 'LocalLlmWebSettingsSave', path: '/local-llm/web/settings-save' },
  // 提示词库
  promptsList: { name: 'LocalLlmPromptsList', path: '/local-llm/prompts/list' },
  promptsSave: { name: 'LocalLlmPromptsSave', path: '/local-llm/prompts/save' },
  promptsDelete: { name: 'LocalLlmPromptsDelete', path: '/local-llm/prompts/delete' },
  promptsUsed: { name: 'LocalLlmPromptsUsed', path: '/local-llm/prompts/used' },
  promptsImport: { name: 'LocalLlmPromptsImport', path: '/local-llm/prompts/import' },
  promptsExport: { name: 'LocalLlmPromptsExport', path: '/local-llm/prompts/export' },
  // 评审模型
  judgeStart: { name: 'LocalLlmJudgeStart', path: '/local-llm/judge/start' },
  judgeStop: { name: 'LocalLlmJudgeStop', path: '/local-llm/judge/stop' },
  judgeActive: { name: 'LocalLlmJudgeActive', path: '/local-llm/judge/active' },
  judgeVerdicts: { name: 'LocalLlmJudgeVerdicts', path: '/local-llm/judge/verdicts' },
  // 写作基准（wbench）
  wbenchList: { name: 'LocalLlmWbenchList', path: '/local-llm/wbench/list' },
  wbenchGet: { name: 'LocalLlmWbenchGet', path: '/local-llm/wbench/get' },
  wbenchSave: { name: 'LocalLlmWbenchSave', path: '/local-llm/wbench/save' },
  wbenchDelete: { name: 'LocalLlmWbenchDelete', path: '/local-llm/wbench/delete' },
  wbenchPrompts: { name: 'LocalLlmWbenchPrompts', path: '/local-llm/wbench/prompts' },
  wbenchSavePrompts: { name: 'LocalLlmWbenchSavePrompts', path: '/local-llm/wbench/save-prompts' },
  wbenchStart: { name: 'LocalLlmWbenchStart', path: '/local-llm/wbench/start' },
  wbenchStop: { name: 'LocalLlmWbenchStop', path: '/local-llm/wbench/stop' },
  // 本地 API 服务器
  apiServerStatus: { name: 'LocalLlmApiServerStatus', path: '/local-llm/api-server/status' },
  apiServerLogs: { name: 'LocalLlmApiServerLogs', path: '/local-llm/api-server/logs' },
  apiServerSettingsGet: { name: 'LocalLlmApiServerSettingsGet', path: '/local-llm/api-server/settings-get' },
  apiServerSettingsSave: { name: 'LocalLlmApiServerSettingsSave', path: '/local-llm/api-server/settings-save' },
  apiServerStart: { name: 'LocalLlmApiServerStart', path: '/local-llm/api-server/start' },
  apiServerStop: { name: 'LocalLlmApiServerStop', path: '/local-llm/api-server/stop' },
  // OpenRouter 云模型
  cloudState: { name: 'LocalLlmCloudState', path: '/local-llm/cloud/state' },
  cloudSetKey: { name: 'LocalLlmCloudSetKey', path: '/local-llm/cloud/set-key' },
  cloudCheckKey: { name: 'LocalLlmCloudCheckKey', path: '/local-llm/cloud/check-key' },
  cloudCatalog: { name: 'LocalLlmCloudCatalog', path: '/local-llm/cloud/catalog' },
  cloudAddModel: { name: 'LocalLlmCloudAddModel', path: '/local-llm/cloud/add-model' },
  cloudUpdateModel: { name: 'LocalLlmCloudUpdateModel', path: '/local-llm/cloud/update-model' },
  cloudRemoveModel: { name: 'LocalLlmCloudRemoveModel', path: '/local-llm/cloud/remove-model' },
  cloudSetOptions: { name: 'LocalLlmCloudSetOptions', path: '/local-llm/cloud/set-options' },
  cloudChat: { name: 'LocalLlmCloudChat', path: '/local-llm/cloud/chat' },
  // 语音
  voiceStatus: { name: 'LocalLlmVoiceStatus', path: '/local-llm/voice/status' },
  voiceTranscribe: { name: 'LocalLlmVoiceTranscribe', path: '/local-llm/voice/transcribe' },
  voiceSpeak: { name: 'LocalLlmVoiceSpeak', path: '/local-llm/voice/speak' },
  voiceStopSpeaking: { name: 'LocalLlmVoiceStopSpeaking', path: '/local-llm/voice/stop-speaking' },
  voiceGet: { name: 'LocalLlmVoiceGet', path: '/local-llm/voice/get' },
  voiceCancelGet: { name: 'LocalLlmVoiceCancelGet', path: '/local-llm/voice/cancel-get' },
  voiceSettingsGet: { name: 'LocalLlmVoiceSettingsGet', path: '/local-llm/voice/settings-get' },
  voiceSettingsSave: { name: 'LocalLlmVoiceSettingsSave', path: '/local-llm/voice/settings-save' },
  // 文档 RAG
  ragList: { name: 'LocalLlmRagList', path: '/local-llm/rag/list' },
  ragAdd: { name: 'LocalLlmRagAdd', path: '/local-llm/rag/add' },
  ragRemove: { name: 'LocalLlmRagRemove', path: '/local-llm/rag/remove' },
  ragReindex: { name: 'LocalLlmRagReindex', path: '/local-llm/rag/reindex' },
  ragSearch: { name: 'LocalLlmRagSearch', path: '/local-llm/rag/search' },
  ragSettingsGet: { name: 'LocalLlmRagSettingsGet', path: '/local-llm/rag/settings-get' },
  ragSettingsSave: { name: 'LocalLlmRagSettingsSave', path: '/local-llm/rag/settings-save' },
  // PDF 读取
  pdfRead: { name: 'LocalLlmPdfRead', path: '/local-llm/pdf/read' },
  // Python 沙箱工具
  pythonSettingsGet: { name: 'LocalLlmPythonSettingsGet', path: '/local-llm/python/settings-get' },
  pythonSettingsSave: { name: 'LocalLlmPythonSettingsSave', path: '/local-llm/python/settings-save' },
  pythonRun: { name: 'LocalLlmPythonRun', path: '/local-llm/python/run' },
  // 手机访问
  phoneStatus: { name: 'LocalLlmPhoneStatus', path: '/local-llm/phone/status' },
  phoneSetEnabled: { name: 'LocalLlmPhoneSetEnabled', path: '/local-llm/phone/set-enabled' },
  phonePairing: { name: 'LocalLlmPhonePairing', path: '/local-llm/phone/pairing' },
  phoneNewToken: { name: 'LocalLlmPhoneNewToken', path: '/local-llm/phone/new-token' },
  phoneDisconnect: { name: 'LocalLlmPhoneDisconnect', path: '/local-llm/phone/disconnect' },
  // vast.ai 租用
  vastStatus: { name: 'LocalLlmVastStatus', path: '/local-llm/vast/status' },
  vastSetKey: { name: 'LocalLlmVastSetKey', path: '/local-llm/vast/set-key' },
  vastOffers: { name: 'LocalLlmVastOffers', path: '/local-llm/vast/offers' },
  vastInstances: { name: 'LocalLlmVastInstances', path: '/local-llm/vast/instances' },
  vastInstanceAction: { name: 'LocalLlmVastInstanceAction', path: '/local-llm/vast/instance-action' },
  vastMachines: { name: 'LocalLlmVastMachines', path: '/local-llm/vast/machines' },
  vastMarkMachine: { name: 'LocalLlmVastMarkMachine', path: '/local-llm/vast/mark-machine' },
  vastUnmarkMachine: { name: 'LocalLlmVastUnmarkMachine', path: '/local-llm/vast/unmark-machine' },
  // vast.ai 租用
  vastRent: { name: 'LocalLlmVastRent', path: '/local-llm/vast/rent' },
  vastRentals: { name: 'LocalLlmVastRentals', path: '/local-llm/vast/rentals' },
  vastAttach: { name: 'LocalLlmVastAttach', path: '/local-llm/vast/attach' },
  vastDetach: { name: 'LocalLlmVastDetach', path: '/local-llm/vast/detach' },
  // 租用实例探测
  remoteProbe: { name: 'LocalLlmRemoteProbe', path: '/local-llm/remote/probe' },
  remoteForgetHostkey: { name: 'LocalLlmRemoteForgetHostkey', path: '/local-llm/remote/forget-hostkey' },
  // 租用实例后台操作
  remoteOpsStart: { name: 'LocalLlmRemoteOpsStart', path: '/local-llm/remote/ops-start' },
  remoteOpsStatus: { name: 'LocalLlmRemoteOpsStatus', path: '/local-llm/remote/ops-status' },
  // 租用实例隧道
  remoteTunnelOpen: { name: 'LocalLlmRemoteTunnelOpen', path: '/local-llm/remote/tunnel-open' },
  remoteTunnelClose: { name: 'LocalLlmRemoteTunnelClose', path: '/local-llm/remote/tunnel-close' },
  remoteTunnelList: { name: 'LocalLlmRemoteTunnelList', path: '/local-llm/remote/tunnel-list' },
  // 实例模型文件列表
  remoteModelFiles: { name: 'LocalLlmRemoteModelFiles', path: '/local-llm/remote/model-files' },
  // 写作训练记录
  writingRecordsInfo: { name: 'LocalLlmWritingRecordsInfo', path: '/local-llm/writing/records-info' },
  writingRecordsExport: {
    name: 'LocalLlmWritingRecordsExport',
    path: '/local-llm/writing/records-export',
  },
  writingRecordsClear: { name: 'LocalLlmWritingRecordsClear', path: '/local-llm/writing/records-clear' },
  // Office 文本读取
  officeRead: { name: 'LocalLlmOfficeRead', path: '/local-llm/office/read' },
  // 设定条目辅助
  writingAssist: { name: 'LocalLlmWritingAssist', path: '/local-llm/writing/assist' },
  // 列出 REA MCP 工具
  reTools: { name: 'LocalLlmReTools', path: '/local-llm/re/tools' },
  // 列出 RE 会话
  reSessions: { name: 'LocalLlmReSessions', path: '/local-llm/re/sessions' },
  // 读取 RE 会话
  reSessionGet: { name: 'LocalLlmReSessionGet', path: '/local-llm/re/session-get' },
  // 新建 RE 会话
  reSessionCreate: { name: 'LocalLlmReSessionCreate', path: '/local-llm/re/session-create' },
  // 删除 RE 会话
  reSessionDelete: { name: 'LocalLlmReSessionDelete', path: '/local-llm/re/session-delete' },
  // RE 会话发送消息（工具循环）
  reTurn: { name: 'LocalLlmReTurn', path: '/local-llm/re/turn' },
  // 更新 RE 会话字段
  reSessionUpdate: { name: 'LocalLlmReSessionUpdate', path: '/local-llm/re/session-update' },
  // 读取 RE 会话轨迹摘要
  reTraces: { name: 'LocalLlmReTraces', path: '/local-llm/re/traces' },
  reOverview: { name: 'LocalLlmReOverview', path: '/local-llm/re/overview' },
  // 导出 RE 轨迹
  reTracesExport: { name: 'LocalLlmReTracesExport', path: '/local-llm/re/traces-export' },
  // 开始 RE 批量运行
  reBatchStart: { name: 'LocalLlmReBatchStart', path: '/local-llm/re/batch-start' },
  reBatchStop: { name: 'LocalLlmReBatchStop', path: '/local-llm/re/batch-stop' },
  // 查询 RE 批量运行状态
  reBatchStatus: { name: 'LocalLlmReBatchStatus', path: '/local-llm/re/batch-status' },
  // 读取 RE 设置
  reSettingsGet: { name: 'LocalLlmReSettingsGet', path: '/local-llm/re/settings-get' },
  // 保存 RE 设置
  reSettingsSave: { name: 'LocalLlmReSettingsSave', path: '/local-llm/re/settings-save' },
  // 列出 RE 练习
  rePracticeList: { name: 'LocalLlmRePracticeList', path: '/local-llm/re/practice-list' },
  // 评分 RE 练习答案
  rePracticeGrade: { name: 'LocalLlmRePracticeGrade', path: '/local-llm/re/practice-grade' },
  // Coding 模式对话
  codingChat: { name: 'LocalLlmCodingChat', path: '/local-llm/coding/chat' },
  // Reverse engineering 模式对话
  reChat: { name: 'LocalLlmReChat', path: '/local-llm/re/chat' },
  // 读取模型最近一次加载使用的预设
  loadedPreset: { name: 'LocalLlmLoadedPreset', path: '/local-llm/loaded-preset' },
  // 开始 GPU 层数加载参数扫描
  gpuSweep: { name: 'LocalLlmGpuSweep', path: '/local-llm/gpu-sweep' },
  // 查询 GPU 层数加载参数扫描状态
  gpuSweepStatus: { name: 'LocalLlmGpuSweepStatus', path: '/local-llm/gpu-sweep/status' },
} as const;

// 管理路由名类型
export type LocalLlmManagementRouteName =
  (typeof LOCAL_LLM_MANAGEMENT_ROUTES)[keyof typeof LOCAL_LLM_MANAGEMENT_ROUTES]['name'];

// 管理路由路径类型
export type LocalLlmManagementRoutePath =
  (typeof LOCAL_LLM_MANAGEMENT_ROUTES)[keyof typeof LOCAL_LLM_MANAGEMENT_ROUTES]['path'];

// 受信分发清单中可在本机安装的模块版本
export interface LocalLlmInstallableModule {
  // 模块唯一标识
  moduleId: string;
  // 模块版本号
  moduleVersion: string;
}

// 可安装模块版本列表响应
export interface LocalLlmDistributionListing {
  // 与当前宿主平台和架构匹配的条目
  modules: LocalLlmInstallableModule[];
}

// 最近修改的模块日志尾部
export interface LocalLlmLogTailResponse {
  // 日志文件名；没有日志时为 null
  file: string | null;
  // 按时间顺序排列的尾部行
  lines: string[];
}

// 本地网关最近一次请求的用量记录
export interface LocalLlmGatewayRequestLogEntry {
  // 记录时间（毫秒时间戳）
  at: number;
  // 网关 ID
  gatewayId: string;
  // 网关名称
  gatewayName: string;
  // 供应商 ID
  providerId: string;
  // 模型 ID
  modelId: string;
  // 输入 token 数
  inputTokens: number;
  // 输出 token 数
  outputTokens: number;
  // 缓存读取 token 数
  cacheReadTokens: number;
  // 缓存写入 token 数
  cacheWriteTokens: number;
  // 合计 token 数
  totalTokens: number;
}

// 本地网关最近请求用量响应
export interface LocalLlmGatewayRequestLogResponse {
  // 按时间倒序的请求用量记录
  entries: LocalLlmGatewayRequestLogEntry[];
}

// Hugging Face 搜索结果中的 GGUF 仓库
export interface LocalLlmDiscoverModel {
  // 仓库 ID（owner/repo）
  id: string;
  // 下载次数
  downloads: number;
  // 点赞数
  likes: number;
  // 是否需要授权访问
  gated: boolean;
  // 最后修改时间（ISO）
  lastModified: string | null;
  // 仓库中的 GGUF 文件名
  ggufFiles: string[];
}

// Hugging Face 搜索响应
export interface LocalLlmDiscoverResponse {
  // 按下载量排序的结果
  models: LocalLlmDiscoverModel[];
}

// Hugging Face 仓库中的一个 GGUF 文件
export interface LocalLlmDiscoverFile {
  // 仓库内文件名
  name: string;
  // 文件字节数
  sizeBytes: number | null;
  // 从文件名推断的量化类型
  quantization: string | null;
  // LFS 对象 sha256
  sha256: string | null;
  // 按 GPU/内存能力粗判的文件适配结果
  fit: LocalLlmDiscoverFit;
  // 本地模型目录是否已经存在同名文件
  downloaded: boolean;
}

// Discover 文件相对当前硬件的粗判结果
export type LocalLlmDiscoverFit = 'fits' | 'partial' | 'too_large' | 'unknown';

// Hugging Face 仓库 GGUF 文件详情响应
export interface LocalLlmDiscoverFilesResponse {
  // 仓库 GGUF 文件列表
  files: LocalLlmDiscoverFile[];
}

// Discover 下载任务状态
export interface LocalLlmModelDownloadStatus {
  // 任务 ID
  taskId: string;
  // 仓库 ID
  repoId: string;
  // 仓库内文件名
  fileName: string;
  // queued / downloading / paused / verifying / done / failed
  state: 'queued' | 'downloading' | 'paused' | 'verifying' | 'done' | 'failed' | 'cancelled';
  // 已下载字节
  loadedBytes: number;
  // 总字节（未知时为 null）
  totalBytes: number | null;
  // 失败原因代码
  error: string | null;
  // 实时下载速度（字节/秒）
  bytesPerSecond?: number;
  // 预计剩余秒数
  etaSeconds?: number | null;
  // 创建时间
  createdAt?: number;
}

// 已下载模型的更新检查结果
export interface LocalLlmModelUpdateNotice {
  // 仓库 ID
  repoId: string;
  // 仓库内文件名
  fileName: string;
  // current / update / removed / missing
  state: 'current' | 'update' | 'removed' | 'missing';
  // 远端文件大小
  remoteSizeBytes: number | null;
  // 远端 sha256
  remoteSha256: string | null;
}

// 更新检查响应
export interface LocalLlmModelUpdateResponse {
  // 检查时间戳
  checkedAt: number;
  // 每个已下载文件的结果
  notices: LocalLlmModelUpdateNotice[];
}

// 本地模型简短速度测试请求
export interface LocalLlmBenchmarkRequest {
  // 已加载的模型 ID
  modelId: string;
  // 可选提示词
  prompt?: string;
  // 最多生成 token 数
  maxTokens?: number;
  // 重复次数（1–5，默认 1）
  runs?: number;
}

// 单次速度测试采样
export interface LocalLlmBenchmarkSample {
  // 总耗时（毫秒）
  elapsedMs: number;
  // 输入 token 数
  promptTokens: number | null;
  // 输出 token 数
  completionTokens: number | null;
  // 输出速度（token/s）
  tokensPerSecond: number | null;
  // 输出字符数
  outputChars: number;
}

// 本地模型简短速度测试结果
export interface LocalLlmBenchmarkResult extends LocalLlmBenchmarkSample {
  // 实际重复次数
  runs: number;
  // 每次采样的原始结果
  samples: LocalLlmBenchmarkSample[];
  // 中位耗时
  medianElapsedMs: number;
  // 中位输出速度
  medianTokensPerSecond: number | null;
}

// 自动 GPU 层数查找结果
export interface LocalLlmAutoGpuLayersResponse {
  // 能放下的最大 GPU 层数；连 0 层都放不下时为 null
  gpuLayers: number | null;
  // 探测轮数
  probes: number;
}

// 可选量化类型
export const LOCAL_LLM_QUANTIZATION_TYPES = [
  'Q8_0',
  'Q6_K',
  'Q5_K_M',
  'Q4_K_M',
  'Q4_K_S',
  'Q3_K_M',
  'Q2_K',
  'IQ4_XS',
  'IQ3_M',
  'IQ2_M',
  'IQ1_M',
  'BF16',
  'F16',
  'F32',
] as const;

// 量化类型
export type LocalLlmQuantizationType = (typeof LOCAL_LLM_QUANTIZATION_TYPES)[number];

// 量化请求
export interface LocalLlmQuantizeRequest {
  // 已扫描的模型 ID
  modelId: string;
  // 目标量化类型
  type: LocalLlmQuantizationType;
  // 是否允许重新量化已量化模型
  allowRequantize?: boolean;
  // 可选已有 imatrix 文件路径
  imatrixPath?: string;
  // 线程数
  threads?: number;
}

// 量化任务状态
export interface LocalLlmQuantizeStatus {
  // 任务 ID
  taskId: string;
  // 模型 ID
  modelId: string;
  // 目标量化类型
  type: LocalLlmQuantizationType;
  // running / done / failed / cancelled
  state: 'running' | 'done' | 'failed' | 'cancelled';
  // 成功后输出文件名
  outputFileName: string | null;
  // 失败原因代码
  error: string | null;
}

// imatrix 生成请求
export interface LocalLlmImatrixRequest {
  // 已扫描的模型 ID
  modelId: string;
  // 校准文本文件路径
  textPath: string;
  // 可选线程数
  threads?: number;
  // 可选最多处理 chunk 数
  chunks?: number;
}

// imatrix 生成任务状态
export interface LocalLlmImatrixStatus {
  // 任务 ID
  taskId: string;
  // 模型 ID
  modelId: string;
  // running / done / failed / cancelled
  state: 'running' | 'done' | 'failed' | 'cancelled';
  // 生成的 imatrix 绝对路径（完成后提供）
  outputPath: string | null;
  // 失败原因代码
  error: string | null;
}

// HF 模型目录转 GGUF 的请求
export interface LocalLlmHfConvertRequest {
  // 包含 config.json 的 Hugging Face 模型目录
  inputDir: string;
  // convert_hf_to_gguf.py 脚本路径（留空则尝试运行时默认位置）
  scriptPath?: string;
  // 输出类型
  outType?: 'f16' | 'bf16' | 'f32' | 'q8_0';
}

// HF 转 GGUF 任务状态
export interface LocalLlmHfConvertStatus {
  // 任务 ID
  taskId: string;
  // 输入目录名（不含完整路径）
  modelName: string;
  // 输出类型
  outType: string;
  // running / done / failed / cancelled
  state: 'running' | 'done' | 'failed' | 'cancelled';
  // 成功后输出文件名
  outputFileName: string | null;
  // 失败原因代码
  error: string | null;
}

// 自定义 llama.cpp 构建状态
export interface LocalLlmLlamaBuildResponse {
  // 构建目录；null 表示使用模块随附构建
  directory: string | null;
  // 是否需要重启/重新加载引擎后生效
  restartRequired: boolean;
}

// 模型级 llama.cpp 构建目录响应
export interface LocalLlmModelBuildResponse {
  // 模型 ID
  modelId: string;
  // 固定构建目录；null 表示使用全局默认构建
  directory: string | null;
}

// PEFT LoRA 目录转 GGUF 请求
export interface LocalLlmLoraConvertRequest {
  // PEFT 目录（含 adapter_config.json + adapter_model.safetensors）
  peftDir: string;
  // 对应的基础模型目录（用于读取 config.json）
  baseDir: string;
  // 可选 convert_lora_to_gguf.py 脚本路径
  scriptPath?: string;
  // 输出类型
  outType?: 'f16' | 'bf16' | 'f32' | 'q8_0';
}

// PEFT LoRA 转 GGUF 任务状态
export interface LocalLlmLoraConvertStatus {
  // 任务 ID
  taskId: string;
  // PEFT 目录名（不含完整路径）
  adapterName: string;
  // 输出类型
  outType: string;
  // running / done / failed / cancelled
  state: 'running' | 'done' | 'failed' | 'cancelled';
  // 成功后输出文件名
  outputFileName: string | null;
  // 失败原因代码
  error: string | null;
}

// 可按模式覆盖本地模型设置的模式（不含普通 Chat）
export const LOCAL_LLM_APP_MODES = ['re', 'adventure', 'writing', 'coding'] as const;

// 按模式设置的模式标识
export type LocalLlmAppMode = (typeof LOCAL_LLM_APP_MODES)[number];

// 按模式的采样覆盖（未写的字段回落到模式内置或默认）
export interface LocalLlmModeSampling {
  temperature?: number;
  top_p?: number;
  top_k?: number;
  min_p?: number;
  repeat_penalty?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
  max_tokens?: number;
  seed?: number;
}

// 某模型在某模式下的覆盖设置；null/缺省字段表示回落
export interface LocalLlmModeDefaults {
  // 加载设置覆盖；null 表示模型默认
  load: LocalLlmLoadPreset | null;
  // 采样覆盖；null 表示模式内置采样
  sampling: LocalLlmModeSampling | null;
  // 模式附加系统提示词（Chat 之外的模式作为附加提示）
  systemPrompt: string;
}

// 全部模型的按模式覆盖设置
export type LocalLlmAllModeDefaults = Record<
  string,
  Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>>
>;

// GPU 层数加载参数扫描请求
export interface LocalLlmGpuSweepRequest {
  // 模型 ID
  modelId: string;
  // 基础加载预设（不含 gpuLayers，或会被 candidates 覆盖）
  preset: LocalLlmLoadRequest['preset'];
  // 待测 GPU 层数候选（最多 8 个）
  candidates: number[];
  // 可选 KV 缓存类型候选（与 gpuLayers 组合后最多 8 档）
  kvCacheTypes?: LocalLlmKvCacheType[];
  // 可选批次大小候选（与其他维度组合后最多 8 档）
  batchSizes?: number[];
  // 可选 CPU MoE 模式候选（与其他维度组合后最多 8 档）
  cpuMoeModes?: LocalLlmCpuMoeMode[];
  // 可选速度测试提示词
  prompt?: string;
  // 最多生成 token 数
  maxTokens?: number;
}

// 扫描中的单个候选结果
export interface LocalLlmGpuSweepRow {
  // GPU 层数
  gpuLayers: number;
  // KV 缓存类型；null 表示使用基础预设
  kvCacheType: LocalLlmKvCacheType | null;
  // 批次大小；null 表示使用基础预设
  batchSize: number | null;
  // CPU MoE 模式；null 表示使用基础预设
  cpuMoeMode: LocalLlmCpuMoeMode | null;
  // pending / running / done / failed
  state: 'pending' | 'running' | 'done' | 'failed';
  // 中位耗时（毫秒）
  elapsedMs: number | null;
  // 中位输出速度（token/s）
  tokensPerSecond: number | null;
  // 加载后相对加载前的实测显存增量（字节）；无采样时为 null
  measuredVramBytes: number | null;
  // 错误代码
  error: string | null;
}

// GPU 层数扫描任务状态
export interface LocalLlmGpuSweepStatus {
  // 任务 ID
  taskId: string;
  // 模型 ID
  modelId: string;
  // running / done / failed
  state: 'running' | 'done' | 'failed';
  // 候选结果
  rows: LocalLlmGpuSweepRow[];
  // 失败原因
  error: string | null;
}

// 拼装本地模型地址，模型 ID 内的冒号会原样保留
export function buildLocalLlmModelAddress(modelId: string): string {
  if (modelId.length === 0) {
    throw new RangeError('local llm model id must not be empty');
  }
  return `${LOCAL_LLM_MODEL_ADDRESS_PREFIX}${modelId}`;
}

// 解析本地模型地址；前缀必须严格匹配 local-llm:，模型 ID 内的冒号保留
export function parseLocalLlmModelAddress(address: string): string | null {
  if (!address.startsWith(LOCAL_LLM_MODEL_ADDRESS_PREFIX)) {
    return null;
  }
  const modelId = address.slice(LOCAL_LLM_MODEL_ADDRESS_PREFIX.length);
  return modelId.length > 0 ? modelId : null;
}

// 判断地址是否属于本地 LLM provider
export function isLocalLlmModelAddress(address: string): boolean {
  return parseLocalLlmModelAddress(address) !== null;
}

// 判断路径是否为模块根目录内的安全相对路径
export function isSafeLocalLlmRelativePath(value: string): boolean {
  return LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX.test(value);
}

// 判断字符串是否为合法的 64 位小写十六进制 sha256
export function isLocalLlmSha256(value: string): boolean {
  return LOCAL_LLM_SHA256_REGEX.test(value);
}

// 规范化模型就绪等待阈值：缺省、非法或越界时回落到默认值或下限
export function resolveLocalLlmReadinessTimeoutMs(configuredMs?: number | null): number {
  if (configuredMs === undefined || configuredMs === null || !Number.isFinite(configuredMs)) {
    return LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS;
  }
  return Math.max(LOCAL_LLM_MIN_READINESS_TIMEOUT_MS, Math.trunc(configuredMs));
}

// 判断主机名是否为本机回环地址；仅接受 127.0.0.1
export function isLocalLlmLoopbackHost(host: string): boolean {
  return host === LOCAL_LLM_LOOPBACK_HOST;
}

// 判断端口号是否合法
export function isLocalLlmPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

// 拼装引擎的 HTTP 基址，非本机回环地址不符合契约
export function buildLocalLlmBaseUrl(port: number): string {
  if (!isLocalLlmPort(port)) {
    throw new RangeError('local llm port must be an integer between 1 and 65535');
  }
  return `http://${LOCAL_LLM_LOOPBACK_HOST}:${port}`;
}

// 拼装引擎鉴权请求头的值，令牌不得为空且不得包含空白字符
export function buildLocalLlmAuthorizationHeader(token: string): string {
  if (token.length === 0 || /\s/.test(token)) {
    throw new RangeError('local llm token must be non-empty without whitespace');
  }
  return `${LOCAL_LLM_AUTH_HEADER_PREFIX}${token}`;
}

// 拼装卸载指定实例的端点路径，实例 ID 会做 URI 编码
export function buildLocalLlmUnloadEndpoint(instanceId: string): string {
  if (instanceId.length === 0) {
    throw new RangeError('local llm instance id must not be empty');
  }
  return LOCAL_LLM_ENDPOINTS.instancesUnload.replace(
    LOCAL_LLM_INSTANCE_ID_PLACEHOLDER,
    encodeURIComponent(instanceId),
  );
}

// 创建稳定故障对象；detail 未提供时为 null
export function createLocalLlmFault(input: {
  code: LocalLlmFaultCode;
  detail?: LocalLlmDiagnosticDetail | null;
}): LocalLlmFault {
  return { code: input.code, detail: input.detail ?? null };
}

// 把任意故障码映射为用户侧唯一提示，底层细节不得透传
export function localLlmUserMessageForFault(faultCode: LocalLlmFaultCode): LocalLlmUnavailableMessage {
  switch (faultCode) {
    default:
      return LOCAL_LLM_UNAVAILABLE_MESSAGE;
  }
}

// 网络源检测条目
export interface LocalLlmNetworkSource {
  id: string;
  label: string;
  url: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error: string | null;
}

// 网络体检结果
export interface LocalLlmNetworkProbeResult {
  sources: LocalLlmNetworkSource[];
  suggestedModelOrder: Array<'huggingface' | 'hf-mirror'>;
  checkedAt: string;
}

// 下载源优先顺序模式
export type LocalLlmNetworkOrderMode = 'hf-first' | 'mirror-first' | 'auto';

// 残留清理条目
export interface LocalLlmCleanupItem {
  fullPath: string;
  relativePath: string;
  name: string;
  sizeBytes: number;
  kind: 'aria2-control' | 'partial-download' | 'backup' | 'temp';
}

// 残留扫描结果
export interface LocalLlmCleanupScan {
  modelsDir: string | null;
  items: LocalLlmCleanupItem[];
  totalBytes: number;
}

// 残留清理结果
export interface LocalLlmCleanupResult {
  removed: string[];
  freedBytes: number;
  failed: Array<{ path: string; error: string }>;
}

// 本地模型导入预览
export interface LocalLlmImportPreviewInfo {
  sourceDir: string;
  targetDir: string;
  files: Array<{ name: string; sizeBytes: number }>;
  totalBytes: number;
  canHardlink: boolean;
}

// 本地模型导入执行结果
export interface LocalLlmImportAppliedInfo {
  imported: string[];
  skipped: string[];
  failed: Array<{ name: string; error: string }>;
  targetDir: string;
  bytesWritten: number;
}

// 导入接口响应
export interface LocalLlmImportResponse {
  canceled: boolean;
  preview?: LocalLlmImportPreviewInfo;
  applied?: LocalLlmImportAppliedInfo;
}

// 监控显卡采样行
// 引擎故障诊断响应
export interface LocalLlmDiagnoseFaultResponse {
  hasFault: boolean;
  faultCode: string | null;
  diagnosis: {
    kind: string;
    title: string;
    steps: string[];
  } | null;
}

// 链接直达仓库解析响应
export interface LocalLlmDiscoverResolveResponse {
  resolved: boolean;
  source?: 'huggingface' | 'modelscope';
  repoId?: string;
  files?: LocalLlmDiscoverFile[];
}

export interface LocalLlmMonitorGpuRow {
  index: number;
  name: string;
  usedMiB: number | null;
  totalMiB: number | null;
  utilPercent: number | null;
  tempC: number | null;
  powerW: number | null;
}

// 监控采样响应
export interface LocalLlmMonitorSampleResponse {
  sampledAt: number;
  // 运行模型上下文预算（token），无加载模型为 null
  contextBudgetTokens: number | null;
  // 首包延迟统计（毫秒）
  ttftStats: { avgMs: number; samples: number };
  // 显卡历史采样序列（时间升序，最多 60 点）
  gpuHistory: Array<{
    at: number;
    usedMiB: number | null;
    totalMiB: number | null;
    utilPercent: number | null;
    tempC: number | null;
    powerW: number | null;
  }>;
  gpu: {
    available: boolean;
    error: string | null;
    gpus: LocalLlmMonitorGpuRow[];
  };
  instances: Array<{ id: string; modelId: string; state: string; activeRequests: number }>;
  recentRequests: Array<{
    at: number;
    model: string;
    status: number;
    durationMs: number;
    tokensPerSecond: number | null;
  }>;
}
