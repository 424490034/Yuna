/**
 * 本地 LLM 共享契约测试：命名常量、纯函数、跨语言夹具与 JSON Schema 一致性。
 *
 * @jest-environment node
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LOCAL_LLM_ACTIVITY_KINDS,
  LOCAL_LLM_ARCHS,
  LOCAL_LLM_AUTH_HEADER_NAME,
  LOCAL_LLM_AUTH_HEADER_PREFIX,
  LOCAL_LLM_AUTH_SCHEME,
  LOCAL_LLM_BACKEND_KINDS,
  LOCAL_LLM_CHAT_FINISH_REASONS,
  LOCAL_LLM_CHAT_ROLES,
  LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS,
  LOCAL_LLM_ENDPOINTS,
  LOCAL_LLM_ENV_DATA_DIR,
  LOCAL_LLM_ENV_TOKEN,
  LOCAL_LLM_FAULT_CODE_LIST,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_GPU_VENDORS,
  LOCAL_LLM_HEALTH_FEATURES,
  LOCAL_LLM_INSTANCE_ID_PLACEHOLDER,
  LOCAL_LLM_INSTANCE_STATES,
  LOCAL_LLM_IPC_CHANNELS,
  LOCAL_LLM_KV_CACHE_TYPES,
  LOCAL_LLM_LOAD_PHASES,
  LOCAL_LLM_LOOPBACK_HOST,
  LOCAL_LLM_MANAGEMENT_ROUTES,
  LOCAL_LLM_MANAGER_STATES,
  LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
  LOCAL_LLM_MODEL_ADDRESS_PREFIX,
  LOCAL_LLM_MODEL_ROLES,
  LOCAL_LLM_MODULE_KIND,
  LOCAL_LLM_MODULE_MANIFEST_FILE_NAME,
  LOCAL_LLM_MODULE_SCHEMA_VERSION,
  LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME,
  LOCAL_LLM_PLATFORMS,
  LOCAL_LLM_PROTOCOL_VERSION,
  LOCAL_LLM_PROVIDER_ID,
  LOCAL_LLM_SSE_DATA_PREFIX,
  LOCAL_LLM_SSE_DONE_MARKER,
  LOCAL_LLM_SSE_ERROR_EVENT,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  LOCAL_LLM_V1_JSON_SCHEMA_FILE_NAME,
  buildLocalLlmAuthorizationHeader,
  buildLocalLlmBaseUrl,
  buildLocalLlmModelAddress,
  buildLocalLlmUnloadEndpoint,
  createLocalLlmFault,
  isLocalLlmLoopbackHost,
  isLocalLlmModelAddress,
  isLocalLlmPort,
  isLocalLlmSha256,
  isSafeLocalLlmRelativePath,
  localLlmUserMessageForFault,
  parseLocalLlmModelAddress,
  resolveLocalLlmReadinessTimeoutMs,
  type LocalLlmFaultCode,
  type LocalLlmHostProfile,
  type LocalLlmModuleManifest,
  type LocalLlmResult,
} from '../contracts';
import {
  buildLocalLlmV1JsonSchema,
  checkLocalLlmModuleHostCompatibility,
  parseLocalLlmHandshakeLine,
  parseLocalLlmModuleManifest,
  validateLocalLlmCapabilitiesResult,
  validateLocalLlmChatCompletionChunk,
  validateLocalLlmChatCompletionResult,
  validateLocalLlmChatRequest,
  validateLocalLlmErrorEnvelope,
  validateLocalLlmHandshake,
  validateLocalLlmHealthResult,
  validateLocalLlmInstancesResult,
  validateLocalLlmLoadRequest,
  validateLocalLlmLoadResult,
  validateLocalLlmModelsResult,
  validateLocalLlmModuleForHost,
  validateLocalLlmModuleManifest,
  validateLocalLlmScanRequest,
  validateLocalLlmScanResult,
  validateLocalLlmSnapshot,
  validateLocalLlmUnloadRequest,
  validateLocalLlmUnloadResult,
} from '../validation';

// 夹具目录绝对路径
const fixturesDir = join(__dirname, '..', 'fixtures');

// JSON Schema 文件绝对路径
const schemaFilePath = join(__dirname, '..', 'local-llm-v1.schema.json');

// 夹具支持的校验目标
type FixtureTarget =
  | 'manifest'
  | 'handshake'
  | 'health'
  | 'capabilities'
  | 'models'
  | 'scanRequest'
  | 'scanResponse'
  | 'loadRequest'
  | 'loadResponse'
  | 'unloadRequest'
  | 'unloadResponse'
  | 'instances'
  | 'errorEnvelope'
  | 'chatRequest'
  | 'chatCompletion'
  | 'chatChunk'
  | 'snapshot';

// 夹具索引中的单个用例
interface FixtureCase {
  // 用例唯一 ID
  id: string;
  // 校验入口
  target: FixtureTarget;
  // 夹具文件名
  file: string;
  // 期望的校验结果
  expect: 'valid' | 'invalid';
  // 期望的稳定故障码，仅 invalid 用例存在
  faultCode?: string;
}

// 夹具索引文件结构
interface FixtureIndexFile {
  // 夹具索引版本
  schemaVersion: number;
  // 契约标识
  contract: string;
  // 说明文本
  description: string;
  // 清单兼容性校验使用的宿主信息
  host: LocalLlmHostProfile;
  // 用例列表
  cases: FixtureCase[];
}

// 读取并解析夹具索引
function readFixtureIndex(): FixtureIndexFile {
  return JSON.parse(readFileSync(join(fixturesDir, 'index.json'), 'utf8')) as FixtureIndexFile;
}

// 夹具索引
const fixtureIndex = readFixtureIndex();

// 读取指定夹具文件
function readFixture(fileName: string): unknown {
  return JSON.parse(readFileSync(join(fixturesDir, fileName), 'utf8')) as unknown;
}

// 夹具目标到校验入口的映射
const fixtureValidators: Record<FixtureTarget, (payload: unknown) => LocalLlmResult<unknown>> = {
  manifest: (payload) =>
    validateLocalLlmModuleForHost({ manifest: payload, host: fixtureIndex.host }),
  handshake: (payload) => validateLocalLlmHandshake(payload),
  health: (payload) => validateLocalLlmHealthResult(payload),
  capabilities: (payload) => validateLocalLlmCapabilitiesResult(payload),
  models: (payload) => validateLocalLlmModelsResult(payload),
  scanRequest: (payload) => validateLocalLlmScanRequest(payload),
  scanResponse: (payload) => validateLocalLlmScanResult(payload),
  loadRequest: (payload) => validateLocalLlmLoadRequest(payload),
  loadResponse: (payload) => validateLocalLlmLoadResult(payload),
  unloadRequest: (payload) => validateLocalLlmUnloadRequest(payload),
  unloadResponse: (payload) => validateLocalLlmUnloadResult(payload),
  instances: (payload) => validateLocalLlmInstancesResult(payload),
  errorEnvelope: (payload) => validateLocalLlmErrorEnvelope(payload),
  chatRequest: (payload) => validateLocalLlmChatRequest(payload),
  chatCompletion: (payload) => validateLocalLlmChatCompletionResult(payload),
  chatChunk: (payload) => validateLocalLlmChatCompletionChunk(payload),
  snapshot: (payload) => validateLocalLlmSnapshot(payload),
};

// 从夹具中读取合法清单
function readValidManifest(): LocalLlmModuleManifest {
  const payload = readFixture('manifest.valid.json');
  const validated = validateLocalLlmModuleManifest(payload);
  if (!validated.ok) {
    throw new Error(`valid manifest fixture rejected: ${validated.fault.code}`);
  }
  return validated.value;
}

describe('跨语言契约夹具', () => {
  it('索引版本、宿主信息与夹具文件保持完整', () => {
    expect(fixtureIndex.schemaVersion).toBe(1);
    expect(fixtureIndex.contract).toBe('local-llm-v1');
    expect(fixtureIndex.host).toEqual({ protocolVersion: 1, platform: 'win32', arch: 'x64' });
    expect(fixtureIndex.cases.length).toBeGreaterThanOrEqual(30);
    const ids = fixtureIndex.cases.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of fixtureIndex.cases) {
      expect(entry.file.endsWith('.json')).toBe(true);
      expect(entry.file).not.toBe('index.json');
      expect(readFixture(entry.file)).toBeDefined();
      expect(fixtureValidators[entry.target]).toBeDefined();
      if (entry.expect === 'valid') {
        expect(entry.faultCode).toBeUndefined();
      } else {
        expect(LOCAL_LLM_FAULT_CODE_LIST).toContain(entry.faultCode);
      }
    }
  });

  it('索引覆盖清单、握手、能力、模型、加载、错误载荷与快照', () => {
    const targets = new Set(fixtureIndex.cases.map((entry) => entry.target));
    expect([...targets].sort()).toEqual([...Object.keys(fixtureValidators)].sort());
    const ids = new Set(fixtureIndex.cases.map((entry) => entry.id));
    expect(ids.size).toBe(fixtureIndex.cases.length);
    expect(ids.has('manifest/unknown-field')).toBe(true);
    expect(ids.has('manifest/traversal')).toBe(true);
    expect(ids.has('manifest/absolute-path')).toBe(true);
    expect(ids.has('manifest/invalid-hash')).toBe(true);
    expect(ids.has('capabilities/empty')).toBe(true);
    expect(ids.has('manifest/protocol-incompatible')).toBe(true);
    expect(ids.has('manifest/platform-incompatible')).toBe(true);
    expect(ids.has('error/envelope-valid')).toBe(true);
  });

  it.each(fixtureIndex.cases)('$id', (fixtureCase: FixtureCase) => {
    const payload = readFixture(fixtureCase.file);
    const result = fixtureValidators[fixtureCase.target](payload);
    if (fixtureCase.expect === 'valid') {
      expect(result.ok).toBe(true);
      return;
    }
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(fixtureCase.faultCode);
      expect(LOCAL_LLM_FAULT_CODE_LIST).toContain(result.fault.code);
    }
  });
});

describe('JSON Schema 单一事实源', () => {
  it('磁盘上的 schema 与 Zod 生成结果完全一致且以换行结尾', () => {
    const schemaText = readFileSync(schemaFilePath, 'utf8');
    const schemaOnDisk = JSON.parse(schemaText) as Record<string, unknown>;
    expect(schemaOnDisk).toEqual(buildLocalLlmV1JsonSchema());
    expect(schemaText.endsWith('\n')).toBe(true);
  });

  it('声明 draft 2020-12 并包含关键命名定义', () => {
    const schema = buildLocalLlmV1JsonSchema() as {
      $schema?: string;
      $defs?: Record<string, Record<string, unknown>>;
    };
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    const defs = schema.$defs ?? {};
    expect(Object.keys(defs)).toEqual(
      expect.arrayContaining([
        'LocalLlmModuleManifest',
        'LocalLlmManifestSignature',
        'LocalLlmHandshake',
        'LocalLlmFault',
        'LocalLlmFaultCode',
        'LocalLlmErrorEnvelope',
        'LocalLlmHealthResponse',
        'LocalLlmCapabilitiesResponse',
        'LocalLlmModelRecord',
        'LocalLlmModelsResponse',
        'LocalLlmLoadRequest',
        'LocalLlmLoadResponse',
        'LocalLlmUnloadRequest',
        'LocalLlmUnloadResponse',
        'LocalLlmChatRequest',
        'LocalLlmChatCompletion',
        'LocalLlmChatCompletionChunk',
        'LocalLlmManagerState',
        'LocalLlmInstanceState',
        'LocalLlmSnapshot',
      ]),
    );
    expect(defs.LocalLlmModuleManifest.additionalProperties).toBe(false);
    expect(defs.LocalLlmFaultCode.enum).toEqual([...LOCAL_LLM_FAULT_CODE_LIST]);
    expect(defs.LocalLlmManagerState.enum).toEqual([...LOCAL_LLM_MANAGER_STATES]);
    expect(defs.LocalLlmInstanceState.enum).toEqual([...LOCAL_LLM_INSTANCE_STATES]);
  });

  it('schema 固化路径、哈希、超时与用户提示约束', () => {
    const schema = buildLocalLlmV1JsonSchema() as {
      $defs?: Record<
        string,
        { properties?: Record<string, { pattern?: string; minimum?: number; const?: unknown }> }
      >;
    };
    const defs = schema.$defs ?? {};
    expect(defs.LocalLlmModuleManifest.properties?.entrypoint.pattern).toContain('[A-Za-z]');
    expect(defs.LocalLlmModuleManifest.properties?.entrypoint.pattern).toContain('\\.\\.?');
    const fileSchema = (
      defs.LocalLlmModuleManifest as {
        properties?: { files?: { items?: { properties?: Record<string, { pattern?: string }> } } };
      }
    ).properties?.files?.items?.properties;
    expect(fileSchema?.path.pattern).toBe(
      defs.LocalLlmModuleManifest.properties?.entrypoint.pattern,
    );
    expect(fileSchema?.sha256.pattern).toBe('^[a-f0-9]{64}$');
    expect(defs.LocalLlmLoadPreset.properties?.readinessTimeoutMs.minimum).toBe(
      LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
    );
    expect(defs.LocalLlmModelRecord.properties?.pairing).toBeDefined();
    const snapshotSchema = buildLocalLlmV1JsonSchema() as {
      $defs?: {
        LocalLlmSnapshot?: {
          properties?: { userMessage?: { anyOf?: Array<{ const?: unknown }> } };
        };
      };
    };
    const userMessageSchema = snapshotSchema.$defs?.LocalLlmSnapshot?.properties?.userMessage;
    expect(JSON.stringify(userMessageSchema)).toContain(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });
});

describe('导出常量冻结', () => {
  it('模块标识、协议版本与统一文案', () => {
    expect(LOCAL_LLM_MODULE_KIND).toBe('yuna-local-llm-module');
    expect(LOCAL_LLM_MODULE_SCHEMA_VERSION).toBe(1);
    expect(LOCAL_LLM_PROTOCOL_VERSION).toBe(1);
    expect(LOCAL_LLM_UNAVAILABLE_MESSAGE).toBe(
      '此功能为增值功能，请联系开发者开通或获取支持。',
    );
    expect(LOCAL_LLM_PROVIDER_ID).toBe('local-llm');
    expect(LOCAL_LLM_MODEL_ADDRESS_PREFIX).toBe('local-llm:');
    expect(LOCAL_LLM_MODULE_MANIFEST_FILE_NAME).toBe('local-llm-module.json');
    expect(LOCAL_LLM_MODULE_SIGNATURE_FILE_NAME).toBe('local-llm-module.sig.json');
    expect(LOCAL_LLM_V1_JSON_SCHEMA_FILE_NAME).toBe('local-llm-v1.schema.json');
  });

  it('状态、平台、后端与能力枚举清单', () => {
    expect(LOCAL_LLM_PLATFORMS).toEqual(['win32', 'darwin', 'linux']);
    expect(LOCAL_LLM_ARCHS).toEqual(['x64', 'arm64']);
    expect(LOCAL_LLM_MANAGER_STATES).toEqual([
      'unconfigured',
      'validating',
      'starting',
      'ready',
      'unavailable',
    ]);
    expect(LOCAL_LLM_INSTANCE_STATES).toEqual([
      'unloaded',
      'queued',
      'loading',
      'ready',
      'busy',
      'idle',
      'unloading',
      'faulted',
    ]);
    expect(LOCAL_LLM_BACKEND_KINDS).toEqual(['cpu', 'cuda', 'rocm', 'vulkan', 'metal']);
    expect(LOCAL_LLM_GPU_VENDORS).toEqual(['nvidia', 'amd', 'intel', 'apple', 'other']);
    expect(LOCAL_LLM_KV_CACHE_TYPES).toEqual([
      'f16',
      'bf16',
      'q8_0',
      'q4_0',
      'q4_1',
      'q5_0',
      'q5_1',
    ]);
    expect(LOCAL_LLM_HEALTH_FEATURES).toEqual([
      'streaming',
      'vision',
      'tool-calling',
      'reasoning',
      'speculative-decoding',
      'lora',
    ]);
    expect(LOCAL_LLM_LOAD_PHASES).toEqual([
      'queued',
      'preparing',
      'loading_weights',
      'warming_up',
    ]);
    expect(LOCAL_LLM_ACTIVITY_KINDS).toEqual([
      'validating',
      'starting',
      'scanning',
      'loading',
      'unloading',
      'downloading',
    ]);
    expect(LOCAL_LLM_MODEL_ROLES).toEqual(['primary', 'mmproj', 'draft', 'lora']);
    expect(LOCAL_LLM_CHAT_ROLES).toEqual(['system', 'developer', 'user', 'assistant', 'tool']);
    expect(LOCAL_LLM_CHAT_FINISH_REASONS).toEqual([
      'stop',
      'length',
      'tool_calls',
      'content_filter',
      'function_call',
    ]);
  });

  it('稳定故障码清单唯一且命名表完整', () => {
    expect(LOCAL_LLM_FAULT_CODE_LIST.length).toBeGreaterThanOrEqual(40);
    expect(new Set(LOCAL_LLM_FAULT_CODE_LIST).size).toBe(LOCAL_LLM_FAULT_CODE_LIST.length);
    expect([...LOCAL_LLM_FAULT_CODE_LIST]).toEqual([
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
    ]);
    const mapped = Object.values(LOCAL_LLM_FAULT_CODES);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect([...mapped].sort()).toEqual([...LOCAL_LLM_FAULT_CODE_LIST].sort());
  });

  it('故障码到用户文案的映射永远返回唯一文案', () => {
    for (const code of LOCAL_LLM_FAULT_CODE_LIST) {
      expect(localLlmUserMessageForFault(code)).toBe(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }
    expect(localLlmUserMessageForFault('definitely-not-a-code' as LocalLlmFaultCode)).toBe(
      LOCAL_LLM_UNAVAILABLE_MESSAGE,
    );
    expect(localLlmUserMessageForFault('model_load_failed' as LocalLlmFaultCode)).not.toContain(
      'stack',
    );
  });

  it('故障对象默认 detail 为 null 且保留传入的结构化 detail', () => {
    const withoutDetail = createLocalLlmFault({ code: 'model_load_failed' });
    expect(withoutDetail).toEqual({ code: 'model_load_failed', detail: null });
    const withDetail = createLocalLlmFault({
      code: LOCAL_LLM_FAULT_CODES.processHealthTimeout,
      detail: { stage: 'health', elapsed_ms: 30000 },
    });
    expect(withDetail).toEqual({
      code: 'process_health_timeout',
      detail: { stage: 'health', elapsed_ms: 30000 },
    });
  });

  it('引擎端点、环境变量、鉴权与流式协议常量', () => {
    expect(LOCAL_LLM_ENDPOINTS).toEqual({
      health: '/v1/health',
      capabilities: '/v1/capabilities',
      models: '/v1/models',
      modelsScan: '/v1/models/scan',
      modelsEstimate: '/v1/models/estimate',
      instances: '/v1/instances',
      instancesLoad: '/v1/instances/load',
      instancesUnload: '/v1/instances/{id}/unload',
      chatCompletions: '/v1/chat/completions',
    });
    expect(LOCAL_LLM_INSTANCE_ID_PLACEHOLDER).toBe('{id}');
    expect(LOCAL_LLM_ENV_TOKEN).toBe('YUNA_LOCAL_LLM_TOKEN');
    expect(LOCAL_LLM_ENV_DATA_DIR).toBe('YUNA_LOCAL_LLM_DATA_DIR');
    expect(LOCAL_LLM_AUTH_HEADER_NAME).toBe('Authorization');
    expect(LOCAL_LLM_AUTH_SCHEME).toBe('Bearer');
    expect(LOCAL_LLM_AUTH_HEADER_PREFIX).toBe('Bearer ');
    expect(LOCAL_LLM_LOOPBACK_HOST).toBe('127.0.0.1');
    expect(LOCAL_LLM_SSE_DATA_PREFIX).toBe('data: ');
    expect(LOCAL_LLM_SSE_DONE_MARKER).toBe('[DONE]');
    expect(LOCAL_LLM_SSE_ERROR_EVENT).toBe('error');
    expect(LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS).toBe(300000);
    expect(LOCAL_LLM_MIN_READINESS_TIMEOUT_MS).toBe(300000);
  });

  it('IPC 通道与管理路由名唯一且路径集中在 /local-llm 前缀', () => {
    expect(LOCAL_LLM_IPC_CHANNELS).toEqual({
      subscribe: 'local-llm:subscribe',
      unsubscribe: 'local-llm:unsubscribe',
      snapshotRequest: 'local-llm:snapshot:request',
      snapshotChanged: 'local-llm:snapshot:changed',
      pickModuleFolder: 'local-llm:module:pick-folder',
      pickModuleFile: 'local-llm:module:pick-file',
      pickDatasetInput: 'local-llm:dataset:pick-input',
    });
    expect(new Set(Object.values(LOCAL_LLM_IPC_CHANNELS)).size).toBe(
      Object.keys(LOCAL_LLM_IPC_CHANNELS).length,
    );
    expect(LOCAL_LLM_MANAGEMENT_ROUTES).toEqual({
      snapshot: { name: 'LocalLlmSnapshot', path: '/local-llm/snapshot' },
      selectModule: { name: 'LocalLlmModuleSelect', path: '/local-llm/module/select' },
      clearModule: { name: 'LocalLlmModuleClear', path: '/local-llm/module/clear' },
      scanModels: { name: 'LocalLlmModelsScan', path: '/local-llm/models/scan' },
      estimateMemory: { name: 'LocalLlmModelsEstimate', path: '/local-llm/models/estimate' },
      loadInstance: { name: 'LocalLlmInstanceLoad', path: '/local-llm/instances/load' },
      unloadInstance: { name: 'LocalLlmInstanceUnload', path: '/local-llm/instances/unload' },
      listDistribution: { name: 'LocalLlmDistributionList', path: '/local-llm/module/distribution' },
      installModule: { name: 'LocalLlmModuleInstall', path: '/local-llm/module/install' },
      logTail: { name: 'LocalLlmLogTail', path: '/local-llm/logs/tail' },
      gatewayRequestLog: {
        name: 'LocalLlmGatewayRequestLog',
        path: '/local-llm/gateway-requests',
      },
      discoverModels: { name: 'LocalLlmDiscoverModels', path: '/local-llm/discover/search' },
      discoverFiles: { name: 'LocalLlmDiscoverFiles', path: '/local-llm/discover/files' },
      downloadDiscoverFile: {
        name: 'LocalLlmDiscoverDownload',
        path: '/local-llm/discover/download',
      },
      downloadDiscoverStatus: {
        name: 'LocalLlmDiscoverDownloadStatus',
        path: '/local-llm/discover/download/status',
      },
      cancelDiscoverDownload: {
        name: 'LocalLlmDiscoverDownloadCancel',
        path: '/local-llm/discover/download/cancel',
      },
      checkModelUpdates: {
        name: 'LocalLlmDiscoverModelUpdates',
        path: '/local-llm/discover/updates',
      },
      benchmark: { name: 'LocalLlmBenchmark', path: '/local-llm/benchmark' },
      autoGpuLayers: {
        name: 'LocalLlmAutoGpuLayers',
        path: '/local-llm/models/auto-gpu-layers',
      },
      quantizeModel: { name: 'LocalLlmQuantize', path: '/local-llm/quantize' },
      quantizeStatus: { name: 'LocalLlmQuantizeStatus', path: '/local-llm/quantize/status' },
      cancelQuantize: { name: 'LocalLlmQuantizeCancel', path: '/local-llm/quantize/cancel' },
      generateImatrix: { name: 'LocalLlmGenerateImatrix', path: '/local-llm/imatrix' },
      imatrixStatus: { name: 'LocalLlmImatrixStatus', path: '/local-llm/imatrix/status' },
      cancelImatrix: { name: 'LocalLlmImatrixCancel', path: '/local-llm/imatrix/cancel' },
      convertHfToGguf: { name: 'LocalLlmConvertHfToGguf', path: '/local-llm/convert' },
      convertHfStatus: { name: 'LocalLlmConvertHfStatus', path: '/local-llm/convert/status' },
      cancelHfConvert: { name: 'LocalLlmConvertHfCancel', path: '/local-llm/convert/cancel' },
      getLlamaBuild: { name: 'LocalLlmLlamaBuild', path: '/local-llm/llama-build' },
      setLlamaBuild: { name: 'LocalLlmLlamaBuildSet', path: '/local-llm/llama-build/set' },
      getModelBuild: { name: 'LocalLlmModelBuild', path: '/local-llm/model-build' },
      setModelBuild: { name: 'LocalLlmModelBuildSet', path: '/local-llm/model-build/set' },
      gpuSweep: { name: 'LocalLlmGpuSweep', path: '/local-llm/gpu-sweep' },
      gpuSweepStatus: { name: 'LocalLlmGpuSweepStatus', path: '/local-llm/gpu-sweep/status' },
      convertLoraToGguf: { name: 'LocalLlmConvertLora', path: '/local-llm/lora-convert' },
      convertLoraStatus: {
        name: 'LocalLlmConvertLoraStatus',
        path: '/local-llm/lora-convert/status',
      },
      cancelLoraConvert: {
        name: 'LocalLlmConvertLoraCancel',
        path: '/local-llm/lora-convert/cancel',
      },
      getModeDefaults: { name: 'LocalLlmModeDefaults', path: '/local-llm/mode-defaults' },
      setModeDefaults: {
        name: 'LocalLlmModeDefaultsSet',
        path: '/local-llm/mode-defaults/set',
      },
      adventureList: { name: 'LocalLlmAdventureList', path: '/local-llm/adventure/list' },
      adventureGet: { name: 'LocalLlmAdventureGet', path: '/local-llm/adventure/get' },
      adventureCreate: { name: 'LocalLlmAdventureCreate', path: '/local-llm/adventure/create' },
      adventureUpdateSetup: {
        name: 'LocalLlmAdventureUpdateSetup',
        path: '/local-llm/adventure/update-setup',
      },
      adventureSetCurrent: {
        name: 'LocalLlmAdventureSetCurrent',
        path: '/local-llm/adventure/set-current',
      },
      adventureEdit: { name: 'LocalLlmAdventureEdit', path: '/local-llm/adventure/edit' },
      adventureDelete: { name: 'LocalLlmAdventureDelete', path: '/local-llm/adventure/delete' },
      adventureDeleteBranch: {
        name: 'LocalLlmAdventureDeleteBranch',
        path: '/local-llm/adventure/delete-branch',
      },
      adventurePlay: { name: 'LocalLlmAdventurePlay', path: '/local-llm/adventure/play' },
      adventureRetry: { name: 'LocalLlmAdventureRetry', path: '/local-llm/adventure/retry' },
      adventureJobs: { name: 'LocalLlmAdventureJobs', path: '/local-llm/adventure/jobs' },
      adventureAbort: { name: 'LocalLlmAdventureAbort', path: '/local-llm/adventure/abort' },
      adventureDismiss: { name: 'LocalLlmAdventureDismiss', path: '/local-llm/adventure/dismiss' },
      adventureStarters: {
        name: 'LocalLlmAdventureStarters',
        path: '/local-llm/adventure/starters',
      },
      adventureModels: { name: 'LocalLlmAdventureModels', path: '/local-llm/adventure/models' },
      adventureExport: { name: 'LocalLlmAdventureExport', path: '/local-llm/adventure/export' },
      buildUpdateCheck: {
        name: 'LocalLlmBuildUpdateCheck',
        path: '/local-llm/build-update/check',
      },
      buildUpdateStatus: {
        name: 'LocalLlmBuildUpdateStatus',
        path: '/local-llm/build-update/status',
      },
      buildUpdateStart: {
        name: 'LocalLlmBuildUpdateStart',
        path: '/local-llm/build-update/start',
      },
      buildUpdateCancel: {
        name: 'LocalLlmBuildUpdateCancel',
        path: '/local-llm/build-update/cancel',
      },
      buildUpdateSwitch: {
        name: 'LocalLlmBuildUpdateSwitch',
        path: '/local-llm/build-update/switch',
      },
      buildUpdateCleanupList: {
        name: 'LocalLlmBuildUpdateCleanupList',
        path: '/local-llm/build-update/cleanup-list',
      },
      buildUpdateCleanup: {
        name: 'LocalLlmBuildUpdateCleanup',
        path: '/local-llm/build-update/cleanup',
      },
      writingList: { name: 'LocalLlmWritingList', path: '/local-llm/writing/list' },
      writingGet: { name: 'LocalLlmWritingGet', path: '/local-llm/writing/get' },
      writingCreate: { name: 'LocalLlmWritingCreate', path: '/local-llm/writing/create' },
      writingUpdate: { name: 'LocalLlmWritingUpdate', path: '/local-llm/writing/update' },
      writingSaveOutline: {
        name: 'LocalLlmWritingSaveOutline',
        path: '/local-llm/writing/save-outline',
      },
      writingSaveScene: {
        name: 'LocalLlmWritingSaveScene',
        path: '/local-llm/writing/save-scene',
      },
      writingDelete: { name: 'LocalLlmWritingDelete', path: '/local-llm/writing/delete' },
      writingStart: { name: 'LocalLlmWritingStart', path: '/local-llm/writing/start' },
      writingJobs: { name: 'LocalLlmWritingJobs', path: '/local-llm/writing/jobs' },
      writingAbort: { name: 'LocalLlmWritingAbort', path: '/local-llm/writing/abort' },
      writingDismiss: { name: 'LocalLlmWritingDismiss', path: '/local-llm/writing/dismiss' },
      writingBibleList: {
        name: 'LocalLlmWritingBibleList',
        path: '/local-llm/writing/bible-list',
      },
      writingBibleCreate: {
        name: 'LocalLlmWritingBibleCreate',
        path: '/local-llm/writing/bible-create',
      },
      writingBibleSave: {
        name: 'LocalLlmWritingBibleSave',
        path: '/local-llm/writing/bible-save',
      },
      writingBibleDelete: {
        name: 'LocalLlmWritingBibleDelete',
        path: '/local-llm/writing/bible-delete',
      },
      writingStateList: {
        name: 'LocalLlmWritingStateList',
        path: '/local-llm/writing/state-list',
      },
      writingStateAdd: { name: 'LocalLlmWritingStateAdd', path: '/local-llm/writing/state-add' },
      writingStateEnd: { name: 'LocalLlmWritingStateEnd', path: '/local-llm/writing/state-end' },
      writingStateDelete: {
        name: 'LocalLlmWritingStateDelete',
        path: '/local-llm/writing/state-delete',
      },
      writingStateUpdateSuggest: {
        name: 'LocalLlmWritingStateUpdateSuggest',
        path: '/local-llm/writing/state-update-suggest',
      },
      writingCheck: { name: 'LocalLlmWritingCheck', path: '/local-llm/writing/check' },
      writingChecks: { name: 'LocalLlmWritingChecks', path: '/local-llm/writing/checks' },
      writingCheckDismiss: {
        name: 'LocalLlmWritingCheckDismiss',
        path: '/local-llm/writing/check-dismiss',
      },
      writingHistoryList: {
        name: 'LocalLlmWritingHistoryList',
        path: '/local-llm/writing/history-list',
      },
      writingHistoryRead: {
        name: 'LocalLlmWritingHistoryRead',
        path: '/local-llm/writing/history-read',
      },
      writingHistoryRestore: {
        name: 'LocalLlmWritingHistoryRestore',
        path: '/local-llm/writing/history-restore',
      },
      writingGuidedGet: {
        name: 'LocalLlmWritingGuidedGet',
        path: '/local-llm/writing/guided-get',
      },
      writingGuidedSave: {
        name: 'LocalLlmWritingGuidedSave',
        path: '/local-llm/writing/guided-save',
      },
      writingGuidedPlanChapters: {
        name: 'LocalLlmWritingGuidedPlanChapters',
        path: '/local-llm/writing/guided-plan-chapters',
      },
      writingGuidedPlanActs: {
        name: 'LocalLlmWritingGuidedPlanActs',
        path: '/local-llm/writing/guided-plan-acts',
      },
      writingGuidedPlanScenes: {
        name: 'LocalLlmWritingGuidedPlanScenes',
        path: '/local-llm/writing/guided-plan-scenes',
      },
      writingTrashList: {
        name: 'LocalLlmWritingTrashList',
        path: '/local-llm/writing/trash-list',
      },
      writingTrashRestore: {
        name: 'LocalLlmWritingTrashRestore',
        path: '/local-llm/writing/trash-restore',
      },
      writingTrashPurge: {
        name: 'LocalLlmWritingTrashPurge',
        path: '/local-llm/writing/trash-purge',
      },
      writingStyleSave: {
        name: 'LocalLlmWritingStyleSave',
        path: '/local-llm/writing/style-save',
      },
      writingInterview: { name: 'LocalLlmWritingInterview', path: '/local-llm/writing/interview' },
      writingExport: { name: 'LocalLlmWritingExport', path: '/local-llm/writing/export' },
      datasetList: { name: 'LocalLlmDatasetList', path: '/local-llm/dataset/list' },
      datasetGet: { name: 'LocalLlmDatasetGet', path: '/local-llm/dataset/get' },
      datasetCreate: { name: 'LocalLlmDatasetCreate', path: '/local-llm/dataset/create' },
      datasetStart: { name: 'LocalLlmDatasetStart', path: '/local-llm/dataset/start' },
      datasetStop: { name: 'LocalLlmDatasetStop', path: '/local-llm/dataset/stop' },
      datasetMark: { name: 'LocalLlmDatasetMark', path: '/local-llm/dataset/mark' },
      datasetRetry: { name: 'LocalLlmDatasetRetry', path: '/local-llm/dataset/retry' },
      datasetDelete: { name: 'LocalLlmDatasetDelete', path: '/local-llm/dataset/delete' },
      datasetExport: { name: 'LocalLlmDatasetExport', path: '/local-llm/dataset/export' },
      webSettingsGet: { name: 'LocalLlmWebSettingsGet', path: '/local-llm/web/settings-get' },
      webSettingsSave: { name: 'LocalLlmWebSettingsSave', path: '/local-llm/web/settings-save' },
      promptsList: { name: 'LocalLlmPromptsList', path: '/local-llm/prompts/list' },
      promptsSave: { name: 'LocalLlmPromptsSave', path: '/local-llm/prompts/save' },
      promptsDelete: { name: 'LocalLlmPromptsDelete', path: '/local-llm/prompts/delete' },
      promptsUsed: { name: 'LocalLlmPromptsUsed', path: '/local-llm/prompts/used' },
      promptsImport: { name: 'LocalLlmPromptsImport', path: '/local-llm/prompts/import' },
      promptsExport: { name: 'LocalLlmPromptsExport', path: '/local-llm/prompts/export' },
      judgeStart: { name: 'LocalLlmJudgeStart', path: '/local-llm/judge/start' },
      judgeStop: { name: 'LocalLlmJudgeStop', path: '/local-llm/judge/stop' },
      judgeActive: { name: 'LocalLlmJudgeActive', path: '/local-llm/judge/active' },
      judgeVerdicts: { name: 'LocalLlmJudgeVerdicts', path: '/local-llm/judge/verdicts' },
      wbenchList: { name: 'LocalLlmWbenchList', path: '/local-llm/wbench/list' },
      wbenchGet: { name: 'LocalLlmWbenchGet', path: '/local-llm/wbench/get' },
      wbenchSave: { name: 'LocalLlmWbenchSave', path: '/local-llm/wbench/save' },
      wbenchDelete: { name: 'LocalLlmWbenchDelete', path: '/local-llm/wbench/delete' },
      wbenchPrompts: { name: 'LocalLlmWbenchPrompts', path: '/local-llm/wbench/prompts' },
      wbenchSavePrompts: { name: 'LocalLlmWbenchSavePrompts', path: '/local-llm/wbench/save-prompts' },
      wbenchStart: { name: 'LocalLlmWbenchStart', path: '/local-llm/wbench/start' },
      wbenchStop: { name: 'LocalLlmWbenchStop', path: '/local-llm/wbench/stop' },
      apiServerStatus: { name: 'LocalLlmApiServerStatus', path: '/local-llm/api-server/status' },
      apiServerLogs: { name: 'LocalLlmApiServerLogs', path: '/local-llm/api-server/logs' },
      apiServerSettingsGet: {
        name: 'LocalLlmApiServerSettingsGet',
        path: '/local-llm/api-server/settings-get',
      },
      apiServerSettingsSave: {
        name: 'LocalLlmApiServerSettingsSave',
        path: '/local-llm/api-server/settings-save',
      },
      apiServerStart: { name: 'LocalLlmApiServerStart', path: '/local-llm/api-server/start' },
      apiServerStop: { name: 'LocalLlmApiServerStop', path: '/local-llm/api-server/stop' },
      cloudState: { name: 'LocalLlmCloudState', path: '/local-llm/cloud/state' },
      cloudSetKey: { name: 'LocalLlmCloudSetKey', path: '/local-llm/cloud/set-key' },
      cloudCheckKey: { name: 'LocalLlmCloudCheckKey', path: '/local-llm/cloud/check-key' },
      cloudCatalog: { name: 'LocalLlmCloudCatalog', path: '/local-llm/cloud/catalog' },
      cloudAddModel: { name: 'LocalLlmCloudAddModel', path: '/local-llm/cloud/add-model' },
      cloudUpdateModel: { name: 'LocalLlmCloudUpdateModel', path: '/local-llm/cloud/update-model' },
      cloudRemoveModel: { name: 'LocalLlmCloudRemoveModel', path: '/local-llm/cloud/remove-model' },
      cloudSetOptions: { name: 'LocalLlmCloudSetOptions', path: '/local-llm/cloud/set-options' },
      cloudChat: { name: 'LocalLlmCloudChat', path: '/local-llm/cloud/chat' },
      voiceStatus: { name: 'LocalLlmVoiceStatus', path: '/local-llm/voice/status' },
      voiceTranscribe: { name: 'LocalLlmVoiceTranscribe', path: '/local-llm/voice/transcribe' },
      voiceSpeak: { name: 'LocalLlmVoiceSpeak', path: '/local-llm/voice/speak' },
      voiceStopSpeaking: {
        name: 'LocalLlmVoiceStopSpeaking',
        path: '/local-llm/voice/stop-speaking',
      },
      voiceGet: { name: 'LocalLlmVoiceGet', path: '/local-llm/voice/get' },
      voiceCancelGet: { name: 'LocalLlmVoiceCancelGet', path: '/local-llm/voice/cancel-get' },
      voiceSettingsGet: { name: 'LocalLlmVoiceSettingsGet', path: '/local-llm/voice/settings-get' },
      voiceSettingsSave: {
        name: 'LocalLlmVoiceSettingsSave',
        path: '/local-llm/voice/settings-save',
      },
      ragList: { name: 'LocalLlmRagList', path: '/local-llm/rag/list' },
      ragAdd: { name: 'LocalLlmRagAdd', path: '/local-llm/rag/add' },
      ragRemove: { name: 'LocalLlmRagRemove', path: '/local-llm/rag/remove' },
      ragReindex: { name: 'LocalLlmRagReindex', path: '/local-llm/rag/reindex' },
      ragSearch: { name: 'LocalLlmRagSearch', path: '/local-llm/rag/search' },
      ragSettingsGet: { name: 'LocalLlmRagSettingsGet', path: '/local-llm/rag/settings-get' },
      ragSettingsSave: { name: 'LocalLlmRagSettingsSave', path: '/local-llm/rag/settings-save' },
      pdfRead: { name: 'LocalLlmPdfRead', path: '/local-llm/pdf/read' },
      pythonSettingsGet: {
        name: 'LocalLlmPythonSettingsGet',
        path: '/local-llm/python/settings-get',
      },
      pythonSettingsSave: {
        name: 'LocalLlmPythonSettingsSave',
        path: '/local-llm/python/settings-save',
      },
      pythonRun: { name: 'LocalLlmPythonRun', path: '/local-llm/python/run' },
      phoneStatus: { name: 'LocalLlmPhoneStatus', path: '/local-llm/phone/status' },
      phoneSetEnabled: { name: 'LocalLlmPhoneSetEnabled', path: '/local-llm/phone/set-enabled' },
      phonePairing: { name: 'LocalLlmPhonePairing', path: '/local-llm/phone/pairing' },
      phoneNewToken: { name: 'LocalLlmPhoneNewToken', path: '/local-llm/phone/new-token' },
      phoneDisconnect: { name: 'LocalLlmPhoneDisconnect', path: '/local-llm/phone/disconnect' },
      vastStatus: { name: 'LocalLlmVastStatus', path: '/local-llm/vast/status' },
      vastSetKey: { name: 'LocalLlmVastSetKey', path: '/local-llm/vast/set-key' },
      vastOffers: { name: 'LocalLlmVastOffers', path: '/local-llm/vast/offers' },
      vastInstances: { name: 'LocalLlmVastInstances', path: '/local-llm/vast/instances' },
      vastInstanceAction: { name: 'LocalLlmVastInstanceAction', path: '/local-llm/vast/instance-action' },
      vastMachines: { name: 'LocalLlmVastMachines', path: '/local-llm/vast/machines' },
      vastMarkMachine: { name: 'LocalLlmVastMarkMachine', path: '/local-llm/vast/mark-machine' },
      vastUnmarkMachine: {
        name: 'LocalLlmVastUnmarkMachine',
        path: '/local-llm/vast/unmark-machine',
      },
      vastRent: { name: 'LocalLlmVastRent', path: '/local-llm/vast/rent' },
      vastRentals: { name: 'LocalLlmVastRentals', path: '/local-llm/vast/rentals' },
      vastAttach: { name: 'LocalLlmVastAttach', path: '/local-llm/vast/attach' },
      vastDetach: { name: 'LocalLlmVastDetach', path: '/local-llm/vast/detach' },
      remoteProbe: { name: 'LocalLlmRemoteProbe', path: '/local-llm/remote/probe' },
      remoteForgetHostkey: {
        name: 'LocalLlmRemoteForgetHostkey',
        path: '/local-llm/remote/forget-hostkey',
      },
      remoteOpsStart: { name: 'LocalLlmRemoteOpsStart', path: '/local-llm/remote/ops-start' },
      remoteOpsStatus: { name: 'LocalLlmRemoteOpsStatus', path: '/local-llm/remote/ops-status' },
      remoteTunnelOpen: { name: 'LocalLlmRemoteTunnelOpen', path: '/local-llm/remote/tunnel-open' },
      remoteTunnelClose: { name: 'LocalLlmRemoteTunnelClose', path: '/local-llm/remote/tunnel-close' },
      remoteTunnelList: { name: 'LocalLlmRemoteTunnelList', path: '/local-llm/remote/tunnel-list' },
      remoteModelFiles: { name: 'LocalLlmRemoteModelFiles', path: '/local-llm/remote/model-files' },
      writingRecordsInfo: {
        name: 'LocalLlmWritingRecordsInfo',
        path: '/local-llm/writing/records-info',
      },
      writingRecordsExport: {
        name: 'LocalLlmWritingRecordsExport',
        path: '/local-llm/writing/records-export',
      },
      writingRecordsClear: {
        name: 'LocalLlmWritingRecordsClear',
        path: '/local-llm/writing/records-clear',
      },
      officeRead: { name: 'LocalLlmOfficeRead', path: '/local-llm/office/read' },
      writingAssist: { name: 'LocalLlmWritingAssist', path: '/local-llm/writing/assist' },
      reTools: { name: 'LocalLlmReTools', path: '/local-llm/re/tools' },
      reSessions: { name: 'LocalLlmReSessions', path: '/local-llm/re/sessions' },
      reSessionGet: { name: 'LocalLlmReSessionGet', path: '/local-llm/re/session-get' },
      reSessionCreate: { name: 'LocalLlmReSessionCreate', path: '/local-llm/re/session-create' },
      reSessionDelete: { name: 'LocalLlmReSessionDelete', path: '/local-llm/re/session-delete' },
      reTurn: { name: 'LocalLlmReTurn', path: '/local-llm/re/turn' },
      reSessionUpdate: { name: 'LocalLlmReSessionUpdate', path: '/local-llm/re/session-update' },
      reTraces: { name: 'LocalLlmReTraces', path: '/local-llm/re/traces' },
      reOverview: { name: 'LocalLlmReOverview', path: '/local-llm/re/overview' },
      reTracesExport: { name: 'LocalLlmReTracesExport', path: '/local-llm/re/traces-export' },
      reBatchStart: { name: 'LocalLlmReBatchStart', path: '/local-llm/re/batch-start' },
      reBatchStop: { name: 'LocalLlmReBatchStop', path: '/local-llm/re/batch-stop' },
      reBatchStatus: { name: 'LocalLlmReBatchStatus', path: '/local-llm/re/batch-status' },
      reSettingsGet: { name: 'LocalLlmReSettingsGet', path: '/local-llm/re/settings-get' },
      reSettingsSave: { name: 'LocalLlmReSettingsSave', path: '/local-llm/re/settings-save' },
      rePracticeList: { name: 'LocalLlmRePracticeList', path: '/local-llm/re/practice-list' },
      rePracticeGrade: { name: 'LocalLlmRePracticeGrade', path: '/local-llm/re/practice-grade' },
      codingChat: { name: 'LocalLlmCodingChat', path: '/local-llm/coding/chat' },
      reChat: { name: 'LocalLlmReChat', path: '/local-llm/re/chat' },
      loadedPreset: { name: 'LocalLlmLoadedPreset', path: '/local-llm/loaded-preset' },
      networkProbe: { name: 'LocalLlmNetworkProbe', path: '/local-llm/network/probe' },
      networkOrder: { name: 'LocalLlmNetworkOrder', path: '/local-llm/network/order' },
      cacheScan: { name: 'LocalLlmCacheScan', path: '/local-llm/cache/scan' },
      cacheClean: { name: 'LocalLlmCacheClean', path: '/local-llm/cache/clean' },
      modelscopeSearch: { name: 'LocalLlmModelScopeSearch', path: '/local-llm/modelscope/search' },
      modelscopeFiles: { name: 'LocalLlmModelScopeFiles', path: '/local-llm/modelscope/files' },
      modelsImport: { name: 'LocalLlmModelsImport', path: '/local-llm/models/import' },
      monitorSample: { name: 'LocalLlmMonitorSample', path: '/local-llm/metrics/sample' },
      diagnoseLastFault: { name: 'LocalLlmDiagnoseLastFault', path: '/local-llm/diagnose/last-fault' },
      discoverResolve: { name: 'LocalLlmDiscoverResolve', path: '/local-llm/discover/resolve' },
      listModelDownloads: { name: 'LocalLlmDownloadsList', path: '/local-llm/downloads/list' },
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
      pauseModelDownload: { name: 'LocalLlmDownloadsPause', path: '/local-llm/downloads/pause' },
      resumeModelDownload: { name: 'LocalLlmDownloadsResume', path: '/local-llm/downloads/resume' },
    });
    const routes = Object.values(LOCAL_LLM_MANAGEMENT_ROUTES);
    expect(new Set(routes.map((route) => route.name)).size).toBe(routes.length);
    expect(new Set(routes.map((route) => route.path)).size).toBe(routes.length);
    for (const route of routes) {
      expect(route.path.startsWith('/local-llm/')).toBe(true);
    }
  });
});

describe('纯函数', () => {
  it.each([
    ['bin/yuna-local-llm.exe', true],
    ['models/qwen.gguf', true],
    ['a/b/c', true],
    ['.hidden/file', true],
    ['models/a..b.gguf', true],
    ['', false],
    ['/abs/path', false],
    ['C:/engine/engine.exe', false],
    ['C:\\engine\\engine.exe', false],
    ['bin\\engine.exe', false],
    ['../outside/engine.exe', false],
    ['a/../b', false],
    ['a/..', false],
    ['..', false],
    ['a/./b', false],
    ['a//b', false],
    ['a/', false],
    ['models/\u0000evil', false],
  ])('isSafeLocalLlmRelativePath(%j) === %s', (value: string, expected: boolean) => {
    expect(isSafeLocalLlmRelativePath(value)).toBe(expected);
  });

  it('isLocalLlmSha256 仅接受 64 位小写十六进制', () => {
    expect(isLocalLlmSha256('a'.repeat(64))).toBe(true);
    expect(isLocalLlmSha256('0123456789abcdef'.repeat(4))).toBe(true);
    expect(isLocalLlmSha256('A'.repeat(64))).toBe(false);
    expect(isLocalLlmSha256('a'.repeat(63))).toBe(false);
    expect(isLocalLlmSha256('a'.repeat(65))).toBe(false);
    expect(isLocalLlmSha256('g'.repeat(64))).toBe(false);
    expect(isLocalLlmSha256('')).toBe(false);
  });

  it('本地模型地址保留模型 ID 内的冒号并严格要求前缀', () => {
    expect(buildLocalLlmModelAddress('qwen2.5-7b-instruct:q4_k_m')).toBe(
      'local-llm:qwen2.5-7b-instruct:q4_k_m',
    );
    expect(buildLocalLlmModelAddress('org:team:model:v1')).toBe('local-llm:org:team:model:v1');
    expect(parseLocalLlmModelAddress('local-llm:qwen2.5-7b-instruct:q4_k_m')).toBe(
      'qwen2.5-7b-instruct:q4_k_m',
    );
    expect(parseLocalLlmModelAddress('local-llm:org:team:model:v1')).toBe('org:team:model:v1');
    expect(parseLocalLlmModelAddress('local-llm:a:b')).toBe('a:b');
    expect(isLocalLlmModelAddress('local-llm:a:b')).toBe(true);
    expect(parseLocalLlmModelAddress('LOCAL-LLM:a')).toBeNull();
    expect(parseLocalLlmModelAddress('local-llm')).toBeNull();
    expect(parseLocalLlmModelAddress('local-llm:')).toBeNull();
    expect(parseLocalLlmModelAddress(' local-llm:a')).toBeNull();
    expect(parseLocalLlmModelAddress('other:local-llm:a')).toBeNull();
    expect(isLocalLlmModelAddress('openai:gpt')).toBe(false);
    expect(() => buildLocalLlmModelAddress('')).toThrow(RangeError);
  });

  it.each([
    [undefined, 300000],
    [null, 300000],
    [Number.NaN, 300000],
    [Number.POSITIVE_INFINITY, 300000],
    [1000, 300000],
    [299999, 300000],
    [300000, 300000],
    [300000.9, 300000],
    [450000, 450000],
    [450000.9, 450000],
    [-1, 300000],
  ])('resolveLocalLlmReadinessTimeoutMs(%s) === %s', (configuredMs, expected: number) => {
    expect(resolveLocalLlmReadinessTimeoutMs(configuredMs)).toBe(expected);
  });

  it('本机地址与端口校验只接受 127.0.0.1 和合法端口', () => {
    expect(isLocalLlmLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLocalLlmLoopbackHost('localhost')).toBe(false);
    expect(isLocalLlmLoopbackHost('::1')).toBe(false);
    expect(isLocalLlmLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLocalLlmLoopbackHost('127.0.0.2')).toBe(false);
    expect(isLocalLlmPort(1)).toBe(true);
    expect(isLocalLlmPort(45123)).toBe(true);
    expect(isLocalLlmPort(65535)).toBe(true);
    expect(isLocalLlmPort(0)).toBe(false);
    expect(isLocalLlmPort(65536)).toBe(false);
    expect(isLocalLlmPort(1.5)).toBe(false);
    expect(isLocalLlmPort(Number.NaN)).toBe(false);
    expect(buildLocalLlmBaseUrl(45123)).toBe('http://127.0.0.1:45123');
    expect(() => buildLocalLlmBaseUrl(0)).toThrow(RangeError);
    expect(() => buildLocalLlmBaseUrl(65536)).toThrow(RangeError);
    expect(() => buildLocalLlmBaseUrl(1.2)).toThrow(RangeError);
  });

  it('鉴权请求头只接受非空且不含空白的令牌', () => {
    expect(buildLocalLlmAuthorizationHeader('fixture-token-123')).toBe(
      'Bearer fixture-token-123',
    );
    expect(() => buildLocalLlmAuthorizationHeader('')).toThrow(RangeError);
    expect(() => buildLocalLlmAuthorizationHeader('two words')).toThrow(RangeError);
    expect(() => buildLocalLlmAuthorizationHeader('line\nbreak')).toThrow(RangeError);
    expect(() => buildLocalLlmAuthorizationHeader('tab\tchar')).toThrow(RangeError);
  });

  it('卸载实例端点对实例 ID 做 URI 编码并拒绝空值', () => {
    expect(LOCAL_LLM_ENDPOINTS.instancesUnload).toBe('/v1/instances/{id}/unload');
    expect(buildLocalLlmUnloadEndpoint('inst-1')).toBe('/v1/instances/inst-1/unload');
    expect(buildLocalLlmUnloadEndpoint('a/b c:中')).toBe(
      `/v1/instances/${encodeURIComponent('a/b c:中')}/unload`,
    );
    expect(() => buildLocalLlmUnloadEndpoint('')).toThrow(RangeError);
  });
});

describe('模块清单语义校验', () => {
  it('合法清单通过结构校验与宿主兼容性校验', () => {
    const manifest = readValidManifest();
    const structurallyValid = validateLocalLlmModuleManifest(manifest);
    expect(structurallyValid.ok).toBe(true);
    expect(
      checkLocalLlmModuleHostCompatibility({
        manifest,
        host: { protocolVersion: 1, platform: 'win32', arch: 'x64' },
      }).ok,
    ).toBe(true);
  });

  it('从文本解析清单并拒绝非法 JSON', () => {
    const text = readFileSync(join(fixturesDir, 'manifest.valid.json'), 'utf8');
    const parsed = parseLocalLlmModuleManifest(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.moduleId).toBe('developer.local-llm');
      expect(parsed.value.entrypoint).toBe('bin/yuna-local-llm.exe');
    }
    const brokenJson = parseLocalLlmModuleManifest('{ not json');
    expect(brokenJson.ok).toBe(false);
    if (!brokenJson.ok) {
      expect(brokenJson.fault.code).toBe('module_manifest_invalid');
    }
    const wrongShape = parseLocalLlmModuleManifest('{}');
    expect(wrongShape.ok).toBe(false);
    if (!wrongShape.ok) {
      expect(wrongShape.fault.code).toBe('module_manifest_invalid');
    }
  });

  it('entrypoint 必须出现在 files 中且 files 路径不得重复', () => {
    const manifest = readValidManifest();
    const missingEntrypoint = validateLocalLlmModuleManifest({
      ...manifest,
      entrypoint: 'bin/other.exe',
    });
    expect(missingEntrypoint.ok).toBe(false);
    if (!missingEntrypoint.ok) {
      expect(missingEntrypoint.fault.code).toBe('module_manifest_entrypoint_missing');
    }
    const duplicated = validateLocalLlmModuleManifest({
      ...manifest,
      files: [manifest.files[0], { ...manifest.files[0], sha256: 'b'.repeat(64) }],
    });
    expect(duplicated.ok).toBe(false);
    if (!duplicated.ok) {
      expect(duplicated.fault.code).toBe('module_manifest_duplicate_file');
    }
  });

  it('宿主协议、平台与架构不兼容时分别给出稳定故障码', () => {
    const manifest = readValidManifest();
    const protocol = checkLocalLlmModuleHostCompatibility({
      manifest: { ...manifest, hostProtocol: { min: 2, max: 3 } },
      host: { protocolVersion: 1, platform: 'win32', arch: 'x64' },
    });
    expect(protocol.ok).toBe(false);
    if (!protocol.ok) {
      expect(protocol.fault.code).toBe('protocol_incompatible');
    }
    const reversed = checkLocalLlmModuleHostCompatibility({
      manifest: { ...manifest, hostProtocol: { min: 2, max: 1 } },
      host: { protocolVersion: 1, platform: 'win32', arch: 'x64' },
    });
    expect(reversed.ok).toBe(false);
    if (!reversed.ok) {
      expect(reversed.fault.code).toBe('protocol_incompatible');
    }
    const platform = checkLocalLlmModuleHostCompatibility({
      manifest,
      host: { protocolVersion: 1, platform: 'linux', arch: 'x64' },
    });
    expect(platform.ok).toBe(false);
    if (!platform.ok) {
      expect(platform.fault.code).toBe('platform_unsupported');
    }
    const arch = checkLocalLlmModuleHostCompatibility({
      manifest,
      host: { protocolVersion: 1, platform: 'win32', arch: 'arm64' },
    });
    expect(arch.ok).toBe(false);
    if (!arch.ok) {
      expect(arch.fault.code).toBe('arch_unsupported');
    }
  });

  it('未知字段被严格拒绝且路径与哈希错误归类到专用故障码', () => {
    const manifest = readValidManifest();
    const unknown = validateLocalLlmModuleManifest({ ...manifest, unknownField: true });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.fault.code).toBe('module_manifest_unknown_field');
    }
    const traversal = validateLocalLlmModuleManifest({
      ...manifest,
      entrypoint: '../outside/engine.exe',
    });
    expect(traversal.ok).toBe(false);
    if (!traversal.ok) {
      expect(traversal.fault.code).toBe('module_manifest_path_unsafe');
    }
    const badHash = validateLocalLlmModuleManifest({
      ...manifest,
      files: [{ ...manifest.files[0], sha256: 'not-a-hash' }],
    });
    expect(badHash.ok).toBe(false);
    if (!badHash.ok) {
      expect(badHash.fault.code).toBe('module_manifest_hash_invalid');
    }
    const badProtocol = validateLocalLlmModuleManifest({
      ...manifest,
      hostProtocol: { min: 0, max: 1 },
    });
    expect(badProtocol.ok).toBe(false);
    if (!badProtocol.ok) {
      expect(badProtocol.fault.code).toBe('protocol_incompatible');
    }
  });
});

describe('握手、结果信封与快照语义', () => {
  it('解析单行握手 JSON，允许末尾一个换行并拒绝多行与非法协议', () => {
    const line = JSON.stringify({ protocolVersion: 1, port: 45123, moduleVersion: '1.0.0' });
    const parsed = parseLocalLlmHandshakeLine(`${line}\n`);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.port).toBe(45123);
    }
    expect(parseLocalLlmHandshakeLine(`${line}\r\n`).ok).toBe(true);
    expect(parseLocalLlmHandshakeLine(line).ok).toBe(true);
    for (const badLine of [
      '',
      'not json',
      `${line}\n${line}`,
      JSON.stringify({ protocolVersion: 2, port: 45123, moduleVersion: '1.0.0' }),
      JSON.stringify({ protocolVersion: 1, port: 0, moduleVersion: '1.0.0' }),
      JSON.stringify({ protocolVersion: 1, port: 45123, moduleVersion: '1.0.0', extra: true }),
      JSON.stringify({ protocolVersion: 1, port: 45123 }),
    ]) {
      const rejected = parseLocalLlmHandshakeLine(badLine);
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) {
        expect(rejected.fault.code).toBe('process_handshake_failed');
      }
    }
  });

  it('结果信封 ok:false 时原样透出引擎故障，结构非法时返回协议错误', () => {
    const engineFault = {
      ok: false,
      fault: {
        code: 'model_load_failed',
        detail: { stage: 'load_weights', exit_code: 1 },
      },
    };
    const health = validateLocalLlmHealthResult(engineFault);
    expect(health.ok).toBe(false);
    if (!health.ok) {
      expect(health.fault).toEqual(engineFault.fault);
    }
    const invalidHealth = validateLocalLlmHealthResult({ ok: true, value: { ready: true } });
    expect(invalidHealth.ok).toBe(false);
    if (!invalidHealth.ok) {
      expect(invalidHealth.fault.code).toBe('engine_protocol_error');
    }
    const invalidEnvelope = validateLocalLlmErrorEnvelope({
      ok: false,
      fault: { code: 'model_load_failed', detail: { authorization: 'Bearer secret' } },
    });
    expect(invalidEnvelope.ok).toBe(false);
    if (!invalidEnvelope.ok) {
      expect(invalidEnvelope.fault.code).toBe('engine_protocol_error');
    }
  });

  it('诊断详情 key 拒绝堆栈、令牌等敏感词并限制小写命名', () => {
    const accepted = validateLocalLlmErrorEnvelope({
      ok: false,
      fault: { code: 'chat_failed', detail: { stage: 'decode', retryable: false } },
    });
    expect(accepted.ok).toBe(true);
    for (const key of ['stack', 'Token', 'access_token', 'apiKey', 'api_key', 'secret', 'password']) {
      const rejected = validateLocalLlmErrorEnvelope({
        ok: false,
        fault: { code: 'chat_failed', detail: { [key]: 'x' } },
      });
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) {
        expect(rejected.fault.code).toBe('engine_protocol_error');
      }
    }
  });

  it('快照只允许统一用户文案，非法原始错误文本被拒绝', () => {
    const valid = validateLocalLlmSnapshot(readFixture('snapshot.valid.json'));
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.userMessage).toBeNull();
      expect(valid.value.instances[0].state).toBe('ready');
    }
    const unavailable = validateLocalLlmSnapshot(readFixture('snapshot.unavailable.valid.json'));
    expect(unavailable.ok).toBe(true);
    if (unavailable.ok) {
      expect(unavailable.value.userMessage).toBe(LOCAL_LLM_UNAVAILABLE_MESSAGE);
      expect(unavailable.value.managerState).toBe('unavailable');
    }
    const invalid = validateLocalLlmSnapshot(readFixture('snapshot.invalid-user-message.json'));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.fault.code).toBe('internal_error');
    }
  });
});
