/**
 * 本地 LLM 共享契约的 Zod 校验实现。
 *
 * 结构校验以 JSON Schema 对应的 Zod Schema 为唯一来源，JSON Schema 由
 * buildLocalLlmV1JsonSchema() 生成并与 local-llm-v1.schema.json 比对。
 * entrypoint 必须属于 files、files 路径不得重复、宿主协议与平台兼容性等跨字段约束
 * 无法由 JSON Schema 表达，放在本文件的语义校验函数中。
 */

import * as z from 'zod';
import {
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_BACKEND_KINDS,
  LOCAL_LLM_CHAT_FINISH_REASONS,
  LOCAL_LLM_CHAT_ROLES,
  LOCAL_LLM_DIAGNOSTIC_KEY_REGEX,
  LOCAL_LLM_FAULT_CODE_LIST,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_GPU_VENDORS,
  LOCAL_LLM_HEALTH_FEATURES,
  LOCAL_LLM_INSTANCE_STATES,
  LOCAL_LLM_CPU_MOE_MODES,
  LOCAL_LLM_DRAFT_GPU_MODES,
  LOCAL_LLM_DRAFT_KINDS,
  LOCAL_LLM_DRAFT_SAMPLINGS,
  LOCAL_LLM_KV_CACHE_TYPES,
  LOCAL_LLM_THINKING_MODES,
  LOCAL_LLM_LOAD_PHASES,
  LOCAL_LLM_MANAGER_STATES,
  LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
  LOCAL_LLM_MODULE_ID_REGEX,
  LOCAL_LLM_MODULE_KIND,
  LOCAL_LLM_MODULE_SCHEMA_VERSION,
  LOCAL_LLM_MODULE_VERSION_REGEX,
  LOCAL_LLM_PLATFORMS,
  LOCAL_LLM_PROTOCOL_VERSION,
  LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX,
  LOCAL_LLM_SHA256_REGEX,
  LOCAL_LLM_ACTIVITY_KINDS,
  createLocalLlmFault,
  type LocalLlmAdvancedParameterSupport,
  type LocalLlmBackendInfo,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmChatChoice,
  type LocalLlmChatCompletion,
  type LocalLlmChatCompletionChunk,
  type LocalLlmChatContentPart,
  type LocalLlmChatDelta,
  type LocalLlmChatDeltaToolCall,
  type LocalLlmChatDeltaToolCallFunction,
  type LocalLlmChatImageUrl,
  type LocalLlmChatMessage,
  type LocalLlmChatRequest,
  type LocalLlmChatResponseMessage,
  type LocalLlmChatStreamOptions,
  type LocalLlmChatToolChoice,
  type LocalLlmToolDefinition,
  type LocalLlmChatChunkChoice,
  type LocalLlmDataLayout,
  type LocalLlmDiagnosticDetail,
  type LocalLlmDiagnosticValue,
  type LocalLlmErrorEnvelope,
  type LocalLlmFault,
  type LocalLlmFaultCode,
  type LocalLlmGpuInfo,
  type LocalLlmHandshake,
  type LocalLlmHardwareInfo,
  type LocalLlmHealthCapabilitiesSummary,
  type LocalLlmHealthResponse,
  type LocalLlmHostProtocol,
  type LocalLlmHostProfile,
  type LocalLlmInstanceInfo,
  type LocalLlmInstanceSnapshot,
  type LocalLlmInstanceState,
  type LocalLlmInstancesResponse,
  type LocalLlmLoadPreset,
  type LocalLlmLoadProgress,
  type LocalLlmLoadRequest,
  type LocalLlmLoadResponse,
  type LocalLlmEstimateResponse,
  type LocalLlmLoraSelection,
  type LocalLlmManagerState,
  type LocalLlmManifestSignature,
  type LocalLlmModelCapabilities,
  type LocalLlmModelPairing,
  type LocalLlmModelRecord,
  type LocalLlmModelResource,
  type LocalLlmModelSummary,
  type LocalLlmModuleFile,
  type LocalLlmModuleManifest,
  type LocalLlmModelsResponse,
  type LocalLlmResult,
  type LocalLlmScanRequest,
  type LocalLlmSnapshot,
  type LocalLlmToolCall,
  type LocalLlmToolCallFunction,
  type LocalLlmUnloadRequest,
  type LocalLlmUnloadResponse,
  type LocalLlmUsage,
} from './contracts';

// 构造指定故障码的失败结果，detail 统一为可空对象
function failure<T>(
  code: LocalLlmFaultCode,
  detail?: LocalLlmDiagnosticDetail | null,
): LocalLlmResult<T> {
  return { ok: false, fault: createLocalLlmFault({ code, detail }) };
}

// 模块文件条目校验 Schema
export const localLlmModuleFileSchema: z.ZodType<LocalLlmModuleFile> = z
  .object({
    path: z.string().regex(LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX),
    sha256: z.string().regex(LOCAL_LLM_SHA256_REGEX),
  })
  .strict();

// 宿主协议兼容范围校验 Schema
export const localLlmHostProtocolSchema: z.ZodType<LocalLlmHostProtocol> = z
  .object({
    min: z.number().int().min(1),
    max: z.number().int().min(1),
  })
  .strict();

// 模块数据目录布局校验 Schema
export const localLlmDataLayoutSchema: z.ZodType<LocalLlmDataLayout> = z
  .object({
    modelsDir: z.string().regex(LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX),
    logsDir: z.string().regex(LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX),
  })
  .strict();

// 模块清单校验 Schema；未知字段由 strict 拒绝
export const localLlmModuleManifestSchema: z.ZodType<LocalLlmModuleManifest> = z
  .object({
    kind: z.literal(LOCAL_LLM_MODULE_KIND),
    schemaVersion: z.literal(LOCAL_LLM_MODULE_SCHEMA_VERSION),
    moduleId: z.string().regex(LOCAL_LLM_MODULE_ID_REGEX),
    moduleVersion: z.string().regex(LOCAL_LLM_MODULE_VERSION_REGEX),
    hostProtocol: localLlmHostProtocolSchema,
    platform: z.enum(LOCAL_LLM_PLATFORMS),
    arch: z.enum(LOCAL_LLM_ARCHS),
    entrypoint: z.string().regex(LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX),
    files: z.array(localLlmModuleFileSchema).min(1),
    dataLayout: localLlmDataLayoutSchema,
  })
  .strict()
  .meta({ id: 'LocalLlmModuleManifest' });

// 清单签名文件校验 Schema，签名值为标准 base64
export const localLlmManifestSignatureSchema: z.ZodType<LocalLlmManifestSignature> = z
  .object({
    algorithm: z.literal('ed25519'),
    keyId: z.string().min(1).max(128),
    signature: z
      .string()
      .min(1)
      .max(1024)
      .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
  })
  .strict()
  .meta({ id: 'LocalLlmManifestSignature' });

// 诊断详情 key 的小写下划线命名与敏感词约束
const localLlmDiagnosticKeySchema = z.string().regex(LOCAL_LLM_DIAGNOSTIC_KEY_REGEX);

// 递归构造诊断值 Schema，允许字符串、数字、布尔、空值、数组与安全键对象
function buildLocalLlmDiagnosticValueSchema(): z.ZodType<LocalLlmDiagnosticValue> {
  return z.lazy(() =>
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(localLlmDiagnosticValueSchema),
      localLlmDiagnosticDetailSchema,
    ]),
  );
}

// 诊断值 Schema
const localLlmDiagnosticValueSchema: z.ZodType<LocalLlmDiagnosticValue> =
  buildLocalLlmDiagnosticValueSchema();

// 结构化诊断详情 Schema，递归限制每一层 key 与值
export const localLlmDiagnosticDetailSchema: z.ZodType<LocalLlmDiagnosticDetail> = z
  .lazy(() => z.record(localLlmDiagnosticKeySchema, localLlmDiagnosticValueSchema))
  .meta({ id: 'LocalLlmDiagnosticDetail' });

// 稳定故障码枚举 Schema
export const localLlmFaultCodeSchema: z.ZodType<LocalLlmFaultCode> = z
  .enum(LOCAL_LLM_FAULT_CODE_LIST)
  .meta({ id: 'LocalLlmFaultCode' });

// 稳定故障对象 Schema
export const localLlmFaultSchema: z.ZodType<LocalLlmFault> = z
  .object({
    code: localLlmFaultCodeSchema,
    detail: localLlmDiagnosticDetailSchema.nullable(),
  })
  .strict()
  .meta({ id: 'LocalLlmFault' });

// 引擎失败响应信封 Schema
export const localLlmErrorEnvelopeSchema: z.ZodType<LocalLlmErrorEnvelope> = z
  .object({
    ok: z.literal(false),
    fault: localLlmFaultSchema,
  })
  .strict()
  .meta({ id: 'LocalLlmErrorEnvelope' });

// 引擎握手线校验 Schema，协议版本固定为 1
export const localLlmHandshakeSchema: z.ZodType<LocalLlmHandshake> = z
  .object({
    protocolVersion: z.literal(LOCAL_LLM_PROTOCOL_VERSION),
    port: z.number().int().min(1).max(65535),
    moduleVersion: z.string().regex(LOCAL_LLM_MODULE_VERSION_REGEX),
  })
  .strict()
  .meta({ id: 'LocalLlmHandshake' });

// 管理器状态枚举 Schema
export const localLlmManagerStateSchema: z.ZodType<LocalLlmManagerState> = z
  .enum(LOCAL_LLM_MANAGER_STATES)
  .meta({ id: 'LocalLlmManagerState' });

// 模型实例状态枚举 Schema
export const localLlmInstanceStateSchema: z.ZodType<LocalLlmInstanceState> = z
  .enum(LOCAL_LLM_INSTANCE_STATES)
  .meta({ id: 'LocalLlmInstanceState' });

// 健康响应能力摘要校验 Schema
const localLlmHealthCapabilitiesSummarySchema: z.ZodType<LocalLlmHealthCapabilitiesSummary> = z
  .object({
    backends: z.array(z.enum(LOCAL_LLM_BACKEND_KINDS)).min(1),
    features: z.array(z.enum(LOCAL_LLM_HEALTH_FEATURES)).min(1),
    modelCount: z.number().int().min(0),
  })
  .strict();

// 健康响应校验 Schema
export const localLlmHealthResponseSchema: z.ZodType<LocalLlmHealthResponse> = z
  .object({
    protocolVersion: z.literal(LOCAL_LLM_PROTOCOL_VERSION),
    moduleVersion: z.string().regex(LOCAL_LLM_MODULE_VERSION_REGEX),
    ready: z.boolean(),
    capabilitiesSummary: localLlmHealthCapabilitiesSummarySchema,
  })
  .strict()
  .meta({ id: 'LocalLlmHealthResponse' });

// 显卡信息校验 Schema
const localLlmGpuInfoSchema: z.ZodType<LocalLlmGpuInfo> = z
  .object({
    index: z.number().int().min(0),
    name: z.string().min(1),
    vendor: z.enum(LOCAL_LLM_GPU_VENDORS),
    memoryBytes: z.number().int().min(0),
    backend: z.enum(LOCAL_LLM_BACKEND_KINDS),
  })
  .strict();

// 硬件信息校验 Schema
const localLlmHardwareInfoSchema: z.ZodType<LocalLlmHardwareInfo> = z
  .object({
    platform: z.enum(LOCAL_LLM_PLATFORMS),
    arch: z.enum(LOCAL_LLM_ARCHS),
    cpuModel: z.string().min(1),
    logicalCores: z.number().int().min(1),
    totalMemoryBytes: z.number().int().min(1),
    availableMemoryBytes: z.number().int().min(0),
    gpus: z.array(localLlmGpuInfoSchema),
  })
  .strict();

// 后端信息校验 Schema
const localLlmBackendInfoSchema: z.ZodType<LocalLlmBackendInfo> = z
  .object({
    kind: z.enum(LOCAL_LLM_BACKEND_KINDS),
    available: z.boolean(),
    deviceCount: z.number().int().min(0),
    version: z.string().min(1).nullable(),
  })
  .strict();

// 模型能力校验 Schema
const localLlmModelCapabilitiesSchema: z.ZodType<LocalLlmModelCapabilities> = z
  .object({
    text: z.boolean(),
    vision: z.boolean(),
    toolCalling: z.boolean(),
    streaming: z.boolean(),
    reasoning: z.boolean(),
    speculativeDecoding: z.boolean(),
    lora: z.boolean(),
  })
  .strict();

// 高级参数支持校验 Schema
const localLlmAdvancedParameterSupportSchema: z.ZodType<LocalLlmAdvancedParameterSupport> = z
  .object({
    contextSize: z.boolean(),
    gpuLayers: z.boolean(),
    threads: z.boolean(),
    batchSize: z.boolean(),
    ubatchSize: z.boolean(),
    flashAttention: z.boolean(),
    kvCacheQuantization: z.boolean(),
    mmap: z.boolean(),
    ropeScaling: z.boolean(),
    tensorSplit: z.boolean(),
    lora: z.boolean(),
    visionProjector: z.boolean(),
    speculativeDecoding: z.boolean(),
    moeOffload: z.boolean(),
    mlock: z.boolean(),
    chatTemplate: z.boolean(),
    extraArgs: z.boolean(),
    thinking: z.boolean(),
  })
  .strict();

// 能力查询响应校验 Schema，后端列表至少一项
export const localLlmCapabilitiesResponseSchema: z.ZodType<LocalLlmCapabilitiesResponse> = z
  .object({
    protocolVersion: z.literal(LOCAL_LLM_PROTOCOL_VERSION),
    moduleVersion: z.string().regex(LOCAL_LLM_MODULE_VERSION_REGEX),
    hardware: localLlmHardwareInfoSchema,
    backends: z.array(localLlmBackendInfoSchema).min(1),
    modelCapabilities: localLlmModelCapabilitiesSchema,
    advancedParameters: localLlmAdvancedParameterSupportSchema,
  })
  .strict()
  .meta({ id: 'LocalLlmCapabilitiesResponse' });

// 模型资源校验 Schema
const localLlmModelResourceSchema: z.ZodType<LocalLlmModelResource> = z
  .object({
    file: z.string().regex(LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX),
    sizeBytes: z.number().int().min(0).nullable(),
    architecture: z.string().max(256).nullable().optional(),
    loraAlpha: z.number().nullable().optional(),
    baseModel: z.string().max(1024).nullable().optional(),
  })
  .strict();

// 模型配对资源校验 Schema
const localLlmModelPairingSchema: z.ZodType<LocalLlmModelPairing> = z
  .object({
    primary: localLlmModelResourceSchema,
    mmproj: localLlmModelResourceSchema.nullable(),
    draft: localLlmModelResourceSchema.nullable(),
    lora: z.array(localLlmModelResourceSchema),
  })
  .strict();

// 模型记录校验 Schema
export const localLlmModelRecordSchema: z.ZodType<LocalLlmModelRecord> = z
  .object({
    id: z.string().min(1).max(256),
    displayName: z.string().min(1).max(256),
    family: z.string().min(1).max(128).nullable(),
    architecture: z.string().min(1).max(128).nullable(),
    quantization: z.string().min(1).max(64).nullable(),
    parameterCount: z.number().int().min(0).nullable(),
    contextLength: z.number().int().min(1).nullable(),
    sizeBytes: z.number().int().min(0),
    capabilities: localLlmModelCapabilitiesSchema,
    pairing: localLlmModelPairingSchema,
    loadable: z.boolean(),
    estimatedMemoryBytes: z.number().int().min(0).nullable(),
    unavailableReason: localLlmFaultCodeSchema.nullable(),
  })
  .strict()
  .meta({ id: 'LocalLlmModelRecord' });

// 模型列表响应校验 Schema
export const localLlmModelsResponseSchema: z.ZodType<LocalLlmModelsResponse> = z
  .object({
    protocolVersion: z.literal(LOCAL_LLM_PROTOCOL_VERSION),
    scannedAt: z.string().min(1),
    models: z.array(localLlmModelRecordSchema),
  })
  .strict()
  .meta({ id: 'LocalLlmModelsResponse' });

// 重新扫描请求校验 Schema
export const localLlmScanRequestSchema: z.ZodType<LocalLlmScanRequest> = z
  .object({
    force: z.boolean().optional(),
  })
  .strict()
  .meta({ id: 'LocalLlmScanRequest' });

// LoRA 选择校验 Schema
const localLlmLoraSelectionSchema: z.ZodType<LocalLlmLoraSelection> = z
  .object({
    file: z.string().regex(LOCAL_LLM_SAFE_RELATIVE_PATH_REGEX),
    scale: z.number().finite().optional(),
  })
  .strict();

// 加载预设校验 Schema，readinessTimeoutMs 不得低于最小阈值
export const localLlmLoadPresetSchema: z.ZodType<LocalLlmLoadPreset> = z
  .object({
    backend: z.enum(LOCAL_LLM_BACKEND_KINDS).optional(),
    contextSize: z.number().int().min(1).optional(),
    gpuLayers: z.number().int().min(0).optional(),
    threads: z.number().int().min(1).optional(),
    batchSize: z.number().int().min(1).optional(),
    ubatchSize: z.number().int().min(1).optional(),
    flashAttention: z.boolean().optional(),
    kvCacheType: z.enum(LOCAL_LLM_KV_CACHE_TYPES).optional(),
    kvCacheTypeK: z.enum(LOCAL_LLM_KV_CACHE_TYPES).optional(),
    kvCacheTypeV: z.enum(LOCAL_LLM_KV_CACHE_TYPES).optional(),
    mmap: z.boolean().optional(),
    seed: z.number().int().min(0).optional(),
    parallel: z.number().int().min(1).optional(),
    tensorSplit: z.array(z.number().finite().min(0)).min(1).optional(),
    mainGpu: z.number().int().min(0).optional(),
    numExpertsUsed: z.number().int().min(0).optional(),
    ropeFrequencyBase: z.number().finite().positive().optional(),
    ropeFrequencyScale: z.number().finite().positive().optional(),
    lora: z.array(localLlmLoraSelectionSchema).optional(),
    idleTimeoutMs: z.number().int().min(0).optional(),
    readinessTimeoutMs: z.number().int().min(LOCAL_LLM_MIN_READINESS_TIMEOUT_MS).optional(),
    useMmproj: z.boolean().optional(),
    mmprojOnCpu: z.boolean().optional(),
    useDraft: z.boolean().optional(),
    draftKind: z.enum(LOCAL_LLM_DRAFT_KINDS).optional(),
    draftTokens: z.number().int().min(1).max(64).optional(),
    draftMinTokens: z.number().int().min(0).max(64).optional(),
    draftPMin: z.number().min(0).max(1).optional(),
    draftSampling: z.enum(LOCAL_LLM_DRAFT_SAMPLINGS).optional(),
    draftGpu: z.enum(LOCAL_LLM_DRAFT_GPU_MODES).optional(),
    draftCacheTypeK: z.enum(LOCAL_LLM_KV_CACHE_TYPES).optional(),
    draftCacheTypeV: z.enum(LOCAL_LLM_KV_CACHE_TYPES).optional(),
    cpuMoeMode: z.enum(LOCAL_LLM_CPU_MOE_MODES).optional(),
    cpuMoeLayers: z.number().int().min(0).optional(),
    mlock: z.boolean().optional(),
    chatTemplate: z.string().max(65536).optional(),
    extraArgs: z.array(z.string().max(2048)).max(256).optional(),
    thinking: z.enum(LOCAL_LLM_THINKING_MODES).optional(),
    reasoningEffort: z.string().max(64).optional(),
    ngramSimple: z.boolean().optional(),
  })
  .strict()
  .meta({ id: 'LocalLlmLoadPreset' });

// 加载请求校验 Schema
export const localLlmLoadRequestSchema: z.ZodType<LocalLlmLoadRequest> = z
  .object({
    modelId: z.string().min(1).max(256),
    preset: localLlmLoadPresetSchema,
  })
  .strict()
  .meta({ id: 'LocalLlmLoadRequest' });

// 加载进度校验 Schema
const localLlmLoadProgressSchema: z.ZodType<LocalLlmLoadProgress> = z
  .object({
    phase: z.enum(LOCAL_LLM_LOAD_PHASES),
    percent: z.number().min(0).max(100).nullable(),
  })
  .strict();

// 引擎实例信息校验 Schema
export const localLlmInstanceInfoSchema: z.ZodType<LocalLlmInstanceInfo> = z
  .object({
    id: z.string().min(1).max(256),
    modelId: z.string().min(1).max(256),
    state: localLlmInstanceStateSchema,
    backend: z.enum(LOCAL_LLM_BACKEND_KINDS).nullable(),
    preset: localLlmLoadPresetSchema,
    activeRequests: z.number().int().min(0),
    queuedRequests: z.number().int().min(0),
    progress: localLlmLoadProgressSchema.nullable(),
    loadedAt: z.string().min(1).nullable(),
    lastUsedAt: z.string().min(1).nullable(),
    fault: localLlmFaultSchema.nullable(),
  })
  .strict()
  .meta({ id: 'LocalLlmInstanceInfo' });

// 加载实例响应校验 Schema
export const localLlmLoadResponseSchema: z.ZodType<LocalLlmLoadResponse> = z
  .object({ instance: localLlmInstanceInfoSchema })
  .strict()
  .meta({ id: 'LocalLlmLoadResponse' });

// 动态显存估算响应 Schema
export const localLlmEstimateResponseSchema: z.ZodType<LocalLlmEstimateResponse> = z
  .object({
    backend: z.enum(LOCAL_LLM_BACKEND_KINDS),
    totalBytes: z.number().int().min(0),
    vramBytes: z.number().int().min(0),
    ramBytes: z.number().int().min(0),
    memoryBudgetBytes: z.number().int().min(0),
    fits: z.boolean(),
  })
  .strict()
  .meta({ id: 'LocalLlmEstimateResponse' });

// 卸载请求校验 Schema
export const localLlmUnloadRequestSchema: z.ZodType<LocalLlmUnloadRequest> = z
  .object({ force: z.boolean().optional() })
  .strict()
  .meta({ id: 'LocalLlmUnloadRequest' });

// 卸载响应校验 Schema
export const localLlmUnloadResponseSchema: z.ZodType<LocalLlmUnloadResponse> = z
  .object({
    instanceId: z.string().min(1).max(256),
    state: localLlmInstanceStateSchema,
  })
  .strict()
  .meta({ id: 'LocalLlmUnloadResponse' });

// 实例列表响应校验 Schema
export const localLlmInstancesResponseSchema: z.ZodType<LocalLlmInstancesResponse> = z
  .object({ instances: z.array(localLlmInstanceInfoSchema) })
  .strict()
  .meta({ id: 'LocalLlmInstancesResponse' });

// 对话图片地址校验 Schema，允许透传扩展字段
const localLlmChatImageUrlSchema: z.ZodType<LocalLlmChatImageUrl> = z
  .object({
    url: z.string().min(1),
    detail: z.enum(['auto', 'low', 'high']).optional(),
  })
  .loose();

// 对话内容片段校验 Schema，允许透传扩展字段
const localLlmChatContentPartSchema: z.ZodType<LocalLlmChatContentPart> = z
  .object({
    type: z.string().min(1),
    text: z.string().optional(),
    image_url: localLlmChatImageUrlSchema.optional(),
  })
  .loose();

// 工具调用函数校验 Schema，允许透传扩展字段
const localLlmToolCallFunctionSchema: z.ZodType<LocalLlmToolCallFunction> = z
  .object({
    name: z.string().min(1),
    arguments: z.string(),
  })
  .loose();

// 工具调用校验 Schema，允许透传扩展字段
const localLlmToolCallSchema: z.ZodType<LocalLlmToolCall> = z
  .object({
    id: z.string().min(1),
    type: z.literal('function'),
    function: localLlmToolCallFunctionSchema,
  })
  .loose();

// 请求工具定义中的函数校验 Schema，允许透传扩展字段
const localLlmToolDefinitionFunctionSchema: z.ZodType<LocalLlmToolDefinition['function']> = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
  })
  .loose();

// 请求工具定义校验 Schema，允许透传扩展字段
const localLlmToolDefinitionSchema: z.ZodType<LocalLlmToolDefinition> = z
  .object({
    type: z.literal('function'),
    function: localLlmToolDefinitionFunctionSchema,
  })
  .loose();

// 工具选择策略校验 Schema
const localLlmChatToolChoiceSchema: z.ZodType<LocalLlmChatToolChoice> = z.union([
  z.enum(['none', 'auto', 'required']),
  z
    .object({
      type: z.literal('function'),
      function: z.object({ name: z.string().min(1) }).strict(),
    })
    .strict(),
]);

// 对话消息校验 Schema，允许透传扩展字段
const localLlmChatMessageSchema: z.ZodType<LocalLlmChatMessage> = z
  .object({
    role: z.enum(LOCAL_LLM_CHAT_ROLES),
    content: z
      .union([z.string(), z.array(localLlmChatContentPartSchema), z.null()])
      .optional(),
    name: z.string().optional(),
    tool_calls: z.array(localLlmToolCallSchema).optional(),
    tool_call_id: z.string().optional(),
  })
  .loose();

// 流式选项校验 Schema，允许透传扩展字段
const localLlmChatStreamOptionsSchema: z.ZodType<LocalLlmChatStreamOptions> = z
  .object({ include_usage: z.boolean().optional() })
  .loose();

// 对话请求校验 Schema，允许透传扩展字段
export const localLlmChatRequestSchema: z.ZodType<LocalLlmChatRequest> = z
  .object({
    model: z.string().min(1).max(256),
    messages: z.array(localLlmChatMessageSchema).min(1),
    stream: z.boolean().optional(),
    temperature: z.number().finite().min(0).max(2).optional(),
    top_p: z.number().finite().min(0).max(1).optional(),
    max_tokens: z.number().int().min(1).optional(),
    max_completion_tokens: z.number().int().min(1).optional(),
    stop: z.union([z.string(), z.array(z.string())]).optional(),
    seed: z.number().int().optional(),
    presence_penalty: z.number().finite().min(-2).max(2).optional(),
    frequency_penalty: z.number().finite().min(-2).max(2).optional(),
    n: z.number().int().min(1).optional(),
    tools: z.array(localLlmToolDefinitionSchema).optional(),
    tool_choice: localLlmChatToolChoiceSchema.optional(),
    reasoning_effort: z.enum(['low', 'medium', 'high']).optional(),
    stream_options: localLlmChatStreamOptionsSchema.optional(),
  })
  .loose()
  .meta({ id: 'LocalLlmChatRequest' });

// token 用量校验 Schema，允许透传扩展字段
const localLlmUsageSchema: z.ZodType<LocalLlmUsage> = z
  .object({
    prompt_tokens: z.number().int().min(0),
    completion_tokens: z.number().int().min(0),
    total_tokens: z.number().int().min(0),
  })
  .loose();

// 非流式响应助手消息校验 Schema，允许透传扩展字段
const localLlmChatResponseMessageSchema: z.ZodType<LocalLlmChatResponseMessage> = z
  .object({
    role: z.literal('assistant'),
    content: z.string().nullable(),
    refusal: z.string().nullable().optional(),
    tool_calls: z.array(localLlmToolCallSchema).optional(),
    reasoning_content: z.string().nullable().optional(),
  })
  .loose();

// 非流式响应候选校验 Schema，允许透传扩展字段
const localLlmChatChoiceSchema: z.ZodType<LocalLlmChatChoice> = z
  .object({
    index: z.number().int().min(0),
    message: localLlmChatResponseMessageSchema,
    finish_reason: z.enum(LOCAL_LLM_CHAT_FINISH_REASONS).nullable(),
    logprobs: z.unknown().optional(),
  })
  .loose();

// 非流式对话响应校验 Schema，允许透传扩展字段
export const localLlmChatCompletionSchema: z.ZodType<LocalLlmChatCompletion> = z
  .object({
    id: z.string().min(1),
    object: z.literal('chat.completion'),
    created: z.number().int().min(0),
    model: z.string().min(1).max(256),
    choices: z.array(localLlmChatChoiceSchema),
    usage: localLlmUsageSchema.optional(),
    system_fingerprint: z.string().optional(),
  })
  .loose()
  .meta({ id: 'LocalLlmChatCompletion' });

// 流式工具调用函数增量校验 Schema，允许透传扩展字段
const localLlmChatDeltaToolCallFunctionSchema: z.ZodType<LocalLlmChatDeltaToolCallFunction> = z
  .object({
    name: z.string().optional(),
    arguments: z.string().optional(),
  })
  .loose();

// 流式工具调用增量校验 Schema，允许透传扩展字段
const localLlmChatDeltaToolCallSchema: z.ZodType<LocalLlmChatDeltaToolCall> = z
  .object({
    index: z.number().int().min(0),
    id: z.string().optional(),
    type: z.literal('function').optional(),
    function: localLlmChatDeltaToolCallFunctionSchema.optional(),
  })
  .loose();

// 流式消息增量校验 Schema，允许透传扩展字段
const localLlmChatDeltaSchema: z.ZodType<LocalLlmChatDelta> = z
  .object({
    role: z.literal('assistant').optional(),
    content: z.string().nullable().optional(),
    reasoning_content: z.string().nullable().optional(),
    tool_calls: z.array(localLlmChatDeltaToolCallSchema).optional(),
  })
  .loose();

// 流式候选增量校验 Schema，允许透传扩展字段
const localLlmChatChunkChoiceSchema: z.ZodType<LocalLlmChatChunkChoice> = z
  .object({
    index: z.number().int().min(0),
    delta: localLlmChatDeltaSchema,
    finish_reason: z.enum(LOCAL_LLM_CHAT_FINISH_REASONS).nullable(),
    logprobs: z.unknown().optional(),
  })
  .loose();

// 流式对话分片校验 Schema，允许透传扩展字段
export const localLlmChatCompletionChunkSchema: z.ZodType<LocalLlmChatCompletionChunk> = z
  .object({
    id: z.string().min(1),
    object: z.literal('chat.completion.chunk'),
    created: z.number().int().min(0),
    model: z.string().min(1).max(256),
    choices: z.array(localLlmChatChunkChoiceSchema),
    usage: localLlmUsageSchema.nullable().optional(),
    system_fingerprint: z.string().optional(),
  })
  .loose()
  .meta({ id: 'LocalLlmChatCompletionChunk' });

// 前端模型摘要校验 Schema
export const localLlmModelSummarySchema: z.ZodType<LocalLlmModelSummary> = z
  .object({
    id: z.string().min(1).max(256),
    displayName: z.string().min(1).max(256),
    family: z.string().min(1).max(128).nullable(),
    quantization: z.string().min(1).max(64).nullable(),
    parameterCount: z.number().int().min(0).nullable(),
    contextLength: z.number().int().min(1).nullable(),
    sizeBytes: z.number().int().min(0),
    capabilities: localLlmModelCapabilitiesSchema,
    resources: z
      .object({
        hasPrimary: z.boolean(),
        primaryFile: z.string().max(1024).nullable().optional(),
        hasMmproj: z.boolean(),
        hasDraft: z.boolean(),
        loraCount: z.number().int().min(0),
        mmprojFile: z.string().max(1024).nullable().optional(),
        draftFile: z.string().max(1024).nullable().optional(),
        loraFiles: z.array(z.string().max(1024)).optional(),
        loraDetails: z
          .array(
            z.object({
              file: z.string().max(1024),
              architecture: z.string().max(256).nullable(),
              loraAlpha: z.number().nullable(),
              baseModel: z.string().max(1024).nullable(),
            }),
          )
          .optional(),
      })
      .strict(),
    estimatedMemoryBytes: z.number().int().min(0).nullable(),
    loadable: z.boolean(),
    instanceId: z.string().min(1).max(256).nullable(),
    instanceState: localLlmInstanceStateSchema.nullable(),
  })
  .strict()
  .meta({ id: 'LocalLlmModelSummary' });

// 前端实例摘要校验 Schema
export const localLlmInstanceSnapshotSchema: z.ZodType<LocalLlmInstanceSnapshot> = z
  .object({
    id: z.string().min(1).max(256),
    modelId: z.string().min(1).max(256),
    state: localLlmInstanceStateSchema,
    backend: z.enum(LOCAL_LLM_BACKEND_KINDS).nullable(),
    progress: localLlmLoadProgressSchema.nullable(),
    activeRequests: z.number().int().min(0),
    queuedRequests: z.number().int().min(0),
    loadedAt: z.string().min(1).nullable(),
    lastUsedAt: z.string().min(1).nullable(),
    canUnload: z.boolean(),
  })
  .strict()
  .meta({ id: 'LocalLlmInstanceSnapshot' });

// 前端派生操作校验 Schema
const localLlmActivitySchema = z
  .object({
    kind: z.enum(LOCAL_LLM_ACTIVITY_KINDS),
    targetId: z.string().min(1).max(256).nullable(),
    percent: z.number().min(0).max(100).nullable(),
  })
  .strict();

// 前端派生视图模型校验 Schema，userMessage 只允许统一文案或 null
export const localLlmSnapshotSchema: z.ZodType<LocalLlmSnapshot> = z
  .object({
    revision: z.number().int().min(0),
    updatedAt: z.string().min(1),
    managerState: localLlmManagerStateSchema,
    configured: z.boolean(),
    module: z
      .object({
        moduleId: z.string().regex(LOCAL_LLM_MODULE_ID_REGEX),
        moduleVersion: z.string().regex(LOCAL_LLM_MODULE_VERSION_REGEX),
        platform: z.enum(LOCAL_LLM_PLATFORMS),
        arch: z.enum(LOCAL_LLM_ARCHS),
        hostProtocol: localLlmHostProtocolSchema,
      })
      .strict()
      .nullable(),
    capabilities: localLlmCapabilitiesResponseSchema.nullable(),
    models: z.array(localLlmModelSummarySchema),
    instances: z.array(localLlmInstanceSnapshotSchema),
    activities: z.array(localLlmActivitySchema),
    userMessage: z.literal('此功能为增值功能，请联系开发者开通或获取支持。').nullable(),
    canSelectModule: z.boolean(),
    canScanModels: z.boolean(),
  })
  .strict()
  .meta({ id: 'LocalLlmSnapshot' });

// 构造带成功值与失败信封的结果 Schema
function createLocalLlmResultSchema<T>(input: {
  valueSchema: z.ZodType<T>;
  id: string;
}): z.ZodType<LocalLlmResult<T>> {
  return z
    .union([
      z.object({ ok: z.literal(true), value: input.valueSchema }).strict(),
      localLlmErrorEnvelopeSchema,
    ])
    .meta({ id: input.id }) as unknown as z.ZodType<LocalLlmResult<T>>;
}

// 健康查询结果 Schema
export const localLlmHealthResultSchema: z.ZodType<LocalLlmResult<LocalLlmHealthResponse>> =
  createLocalLlmResultSchema({ valueSchema: localLlmHealthResponseSchema, id: 'LocalLlmHealthResult' });

// 能力查询结果 Schema
export const localLlmCapabilitiesResultSchema: z.ZodType<
  LocalLlmResult<LocalLlmCapabilitiesResponse>
> = createLocalLlmResultSchema({
  valueSchema: localLlmCapabilitiesResponseSchema,
  id: 'LocalLlmCapabilitiesResult',
});

// 模型列表结果 Schema
export const localLlmModelsResultSchema: z.ZodType<LocalLlmResult<LocalLlmModelsResponse>> =
  createLocalLlmResultSchema({ valueSchema: localLlmModelsResponseSchema, id: 'LocalLlmModelsResult' });

// 重新扫描结果 Schema
export const localLlmScanResultSchema: z.ZodType<LocalLlmResult<LocalLlmModelsResponse>> =
  createLocalLlmResultSchema({ valueSchema: localLlmModelsResponseSchema, id: 'LocalLlmScanResult' });

// 加载实例结果 Schema
export const localLlmLoadResultSchema: z.ZodType<LocalLlmResult<LocalLlmLoadResponse>> =
  createLocalLlmResultSchema({ valueSchema: localLlmLoadResponseSchema, id: 'LocalLlmLoadResult' });

// 动态显存估算结果 Schema
export const localLlmEstimateResultSchema: z.ZodType<LocalLlmResult<LocalLlmEstimateResponse>> =
  createLocalLlmResultSchema({
    valueSchema: localLlmEstimateResponseSchema,
    id: 'LocalLlmEstimateResult',
  });

// 卸载实例结果 Schema
export const localLlmUnloadResultSchema: z.ZodType<LocalLlmResult<LocalLlmUnloadResponse>> =
  createLocalLlmResultSchema({ valueSchema: localLlmUnloadResponseSchema, id: 'LocalLlmUnloadResult' });

// 实例列表结果 Schema
export const localLlmInstancesResultSchema: z.ZodType<LocalLlmResult<LocalLlmInstancesResponse>> =
  createLocalLlmResultSchema({
    valueSchema: localLlmInstancesResponseSchema,
    id: 'LocalLlmInstancesResult',
  });

// 非流式对话结果 Schema
export const localLlmChatCompletionResultSchema: z.ZodType<
  LocalLlmResult<LocalLlmChatCompletion>
> = createLocalLlmResultSchema({
  valueSchema: localLlmChatCompletionSchema,
  id: 'LocalLlmChatCompletionResult',
});

// 契约根 Schema，仅用于汇总并生成 $defs 中的命名定义
const localLlmV1BundleSchema = z
  .object({
    manifest: localLlmModuleManifestSchema,
    manifestSignature: localLlmManifestSignatureSchema,
    handshake: localLlmHandshakeSchema,
    fault: localLlmFaultSchema,
    errorEnvelope: localLlmErrorEnvelopeSchema,
    healthResult: localLlmHealthResultSchema,
    capabilitiesResult: localLlmCapabilitiesResultSchema,
    modelsResult: localLlmModelsResultSchema,
    scanRequest: localLlmScanRequestSchema,
    scanResult: localLlmScanResultSchema,
    loadRequest: localLlmLoadRequestSchema,
    loadResult: localLlmLoadResultSchema,
    estimateResult: localLlmEstimateResultSchema,
    unloadRequest: localLlmUnloadRequestSchema,
    unloadResult: localLlmUnloadResultSchema,
    instancesResult: localLlmInstancesResultSchema,
    chatRequest: localLlmChatRequestSchema,
    chatCompletionResult: localLlmChatCompletionResultSchema,
    chatCompletionChunk: localLlmChatCompletionChunkSchema,
    snapshot: localLlmSnapshotSchema,
  })
  .strict();

// 生成与 local-llm-v1.schema.json 完全等价的 JSON Schema 对象；命名定义来自各 Schema 的 meta.id
export function buildLocalLlmV1JsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(localLlmV1BundleSchema, {
    target: 'draft-2020-12',
  }) as unknown as Record<string, unknown>;
}

// 判断校验问题路径是否属于模块清单中的路径字段
function isLocalLlmManifestPathIssue(path: readonly PropertyKey[]): boolean {
  return (
    path[0] === 'entrypoint' ||
    path[0] === 'dataLayout' ||
    (path[0] === 'files' && path[2] === 'path')
  );
}

// 判断校验问题路径是否属于模块清单中的哈希字段
function isLocalLlmManifestHashIssue(path: readonly PropertyKey[]): boolean {
  return path[0] === 'files' && path[2] === 'sha256';
}

// 把模块清单的首个结构校验问题归类为稳定故障码
function classifyLocalLlmManifestIssues(issues: readonly z.core.$ZodIssue[]): LocalLlmFaultCode {
  for (const issue of issues) {
    const path = issue.path ?? [];
    if (issue.code === 'unrecognized_keys') {
      return LOCAL_LLM_FAULT_CODES.moduleManifestUnknownField;
    }
    if (issue.code === 'invalid_format') {
      if (isLocalLlmManifestPathIssue(path)) {
        return LOCAL_LLM_FAULT_CODES.moduleManifestPathUnsafe;
      }
      if (isLocalLlmManifestHashIssue(path)) {
        return LOCAL_LLM_FAULT_CODES.moduleManifestHashInvalid;
      }
    }
    if (path[0] === 'hostProtocol' && path.length > 1) {
      return LOCAL_LLM_FAULT_CODES.protocolIncompatible;
    }
  }
  return LOCAL_LLM_FAULT_CODES.moduleManifestInvalid;
}

// 校验模块清单结构，并检查 entrypoint 归属与 files 路径唯一性
export function validateLocalLlmModuleManifest(
  input: unknown,
): LocalLlmResult<LocalLlmModuleManifest> {
  const parsed = localLlmModuleManifestSchema.safeParse(input);
  if (!parsed.success) {
    return failure(classifyLocalLlmManifestIssues(parsed.error.issues));
  }
  const manifest = parsed.data;
  const filePaths = manifest.files.map((file) => file.path);
  if (new Set(filePaths).size !== filePaths.length) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestDuplicateFile, { field: 'files' });
  }
  if (!filePaths.includes(manifest.entrypoint)) {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestEntrypointMissing, {
      field: 'entrypoint',
    });
  }
  return { ok: true, value: manifest };
}

// 校验模块是否兼容宿主协议、平台与架构
export function checkLocalLlmModuleHostCompatibility(input: {
  manifest: LocalLlmModuleManifest;
  host: LocalLlmHostProfile;
}): LocalLlmResult<LocalLlmModuleManifest> {
  const { manifest, host } = input;
  const { min, max } = manifest.hostProtocol;
  if (min > max || host.protocolVersion < min || host.protocolVersion > max) {
    return failure(LOCAL_LLM_FAULT_CODES.protocolIncompatible, {
      host_protocol: host.protocolVersion,
      min,
      max,
    });
  }
  if (manifest.platform !== host.platform) {
    return failure(LOCAL_LLM_FAULT_CODES.platformUnsupported, {
      manifest_platform: manifest.platform,
      host_platform: host.platform,
    });
  }
  if (manifest.arch !== host.arch) {
    return failure(LOCAL_LLM_FAULT_CODES.archUnsupported, {
      manifest_arch: manifest.arch,
      host_arch: host.arch,
    });
  }
  return { ok: true, value: manifest };
}

// 校验模块清单结构与宿主兼容性
export function validateLocalLlmModuleForHost(input: {
  manifest: unknown;
  host: LocalLlmHostProfile;
}): LocalLlmResult<LocalLlmModuleManifest> {
  const validated = validateLocalLlmModuleManifest(input.manifest);
  if (!validated.ok) {
    return validated;
  }
  return checkLocalLlmModuleHostCompatibility({ manifest: validated.value, host: input.host });
}

// 从清单文本解析并校验模块清单
export function parseLocalLlmModuleManifest(text: string): LocalLlmResult<LocalLlmModuleManifest> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return failure(LOCAL_LLM_FAULT_CODES.moduleManifestInvalid, { reason: 'invalid_json' });
  }
  return validateLocalLlmModuleManifest(parsed);
}

// 校验标准输出握手对象
export function validateLocalLlmHandshake(input: unknown): LocalLlmResult<LocalLlmHandshake> {
  const parsed = localLlmHandshakeSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.processHandshakeFailed, {
      reason: 'invalid_handshake',
    });
  }
  return { ok: true, value: parsed.data };
}

// 解析标准输出中的单行握手 JSON，允许末尾带一个换行
export function parseLocalLlmHandshakeLine(line: string): LocalLlmResult<LocalLlmHandshake> {
  const normalized = line.endsWith('\r\n')
    ? line.slice(0, -2)
    : line.endsWith('\n')
      ? line.slice(0, -1)
      : line;
  if (normalized.length === 0 || normalized.includes('\n') || normalized.includes('\r')) {
    return failure(LOCAL_LLM_FAULT_CODES.processHandshakeFailed, { reason: 'invalid_line' });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    return failure(LOCAL_LLM_FAULT_CODES.processHandshakeFailed, { reason: 'invalid_json' });
  }
  return validateLocalLlmHandshake(parsed);
}

// 解析引擎结果信封：校验失败返回协议错误，ok:false 时原样透出故障
function parseLocalLlmEngineResult<T>(input: {
  schema: z.ZodType<LocalLlmResult<T>>;
  payload: unknown;
  invalidCode: LocalLlmFaultCode;
}): LocalLlmResult<T> {
  const parsed = input.schema.safeParse(input.payload);
  if (!parsed.success) {
    return failure(input.invalidCode, { reason: 'invalid_engine_payload' });
  }
  if (!parsed.data.ok) {
    return { ok: false, fault: parsed.data.fault };
  }
  return { ok: true, value: parsed.data.value };
}

// 校验并解析健康查询响应
export function validateLocalLlmHealthResult(input: unknown): LocalLlmResult<LocalLlmHealthResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmHealthResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析能力查询响应
export function validateLocalLlmCapabilitiesResult(
  input: unknown,
): LocalLlmResult<LocalLlmCapabilitiesResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmCapabilitiesResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析模型列表响应
export function validateLocalLlmModelsResult(input: unknown): LocalLlmResult<LocalLlmModelsResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmModelsResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析重新扫描响应
export function validateLocalLlmScanResult(input: unknown): LocalLlmResult<LocalLlmModelsResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmScanResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析加载实例响应
export function validateLocalLlmLoadResult(input: unknown): LocalLlmResult<LocalLlmLoadResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmLoadResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析动态显存估算响应
export function validateLocalLlmEstimateResult(
  input: unknown,
): LocalLlmResult<LocalLlmEstimateResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmEstimateResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析卸载实例响应
export function validateLocalLlmUnloadResult(input: unknown): LocalLlmResult<LocalLlmUnloadResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmUnloadResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析实例列表响应
export function validateLocalLlmInstancesResult(
  input: unknown,
): LocalLlmResult<LocalLlmInstancesResponse> {
  return parseLocalLlmEngineResult({
    schema: localLlmInstancesResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析非流式对话响应
export function validateLocalLlmChatCompletionResult(
  input: unknown,
): LocalLlmResult<LocalLlmChatCompletion> {
  return parseLocalLlmEngineResult({
    schema: localLlmChatCompletionResultSchema,
    payload: input,
    invalidCode: LOCAL_LLM_FAULT_CODES.engineProtocolError,
  });
}

// 校验并解析引擎失败响应信封，成功时返回值表示信封本身合法
export function validateLocalLlmErrorEnvelope(input: unknown): LocalLlmResult<LocalLlmFault> {
  const parsed = localLlmErrorEnvelopeSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.engineProtocolError, {
      reason: 'invalid_error_envelope',
    });
  }
  return { ok: true, value: parsed.data.fault };
}

// 校验并解析流式对话分片
export function validateLocalLlmChatCompletionChunk(
  input: unknown,
): LocalLlmResult<LocalLlmChatCompletionChunk> {
  const parsed = localLlmChatCompletionChunkSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.engineProtocolError, {
      reason: 'invalid_chat_chunk',
    });
  }
  return { ok: true, value: parsed.data };
}

// 校验重新扫描请求
export function validateLocalLlmScanRequest(input: unknown): LocalLlmResult<LocalLlmScanRequest> {
  const parsed = localLlmScanRequestSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.engineRequestInvalid, {
      reason: 'invalid_scan_request',
    });
  }
  return { ok: true, value: parsed.data };
}

// 校验加载实例请求
export function validateLocalLlmLoadRequest(input: unknown): LocalLlmResult<LocalLlmLoadRequest> {
  const parsed = localLlmLoadRequestSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.engineRequestInvalid, {
      reason: 'invalid_load_request',
    });
  }
  return { ok: true, value: parsed.data };
}

// 校验卸载实例请求
export function validateLocalLlmUnloadRequest(input: unknown): LocalLlmResult<LocalLlmUnloadRequest> {
  const parsed = localLlmUnloadRequestSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.engineRequestInvalid, {
      reason: 'invalid_unload_request',
    });
  }
  return { ok: true, value: parsed.data };
}

// 校验对话请求
export function validateLocalLlmChatRequest(input: unknown): LocalLlmResult<LocalLlmChatRequest> {
  const parsed = localLlmChatRequestSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.chatRequestInvalid, {
      reason: 'invalid_chat_request',
    });
  }
  return { ok: true, value: parsed.data };
}

// 校验主进程生成的派生快照，拒绝非统一文案的用户提示
export function validateLocalLlmSnapshot(input: unknown): LocalLlmResult<LocalLlmSnapshot> {
  const parsed = localLlmSnapshotSchema.safeParse(input);
  if (!parsed.success) {
    return failure(LOCAL_LLM_FAULT_CODES.internalError, {
      reason: 'invalid_snapshot',
    });
  }
  return { ok: true, value: parsed.data };
}
