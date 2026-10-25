/**
 * @jest-environment node
 */
// info NodeTraceService 单元测试
// info 覆盖：init 幂等性、shutdown 重新 init、activated 状态、偏好未启用跳过
// info 偏差说明：源码导出名为 FunctionSpanExporter（文件名为 FuncSpanExporter），mock 导出须用 FunctionSpanExporter
// info 偏差说明：logger 位于 src/main/utils/logger.ts，从 __tests__ 出发为 4 个 ../（模板原 5 个 ../ 错误）

// info mock logger 模块（避免 electron/electron-log 依赖链）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  },
}));

// info mock tracePreference 模块（控制 init 是否激活）
const mockIsTracePreferenceEnabled = jest.fn();
jest.mock('../tracePreference', () => ({
  isTracePreferenceEnabled: mockIsTracePreferenceEnabled,
}));

// info mock CacheBatchSpanProcessor（避免 @opentelemetry/sdk-trace-base 依赖）
jest.mock('../../traceCore/processors/CacheSpanProcessor', () => ({
  CacheBatchSpanProcessor: jest.fn().mockImplementation(() => ({
    onStart: jest.fn(),
    onEnd: jest.fn(),
    shutdown: jest.fn(async () => {}),
    forceFlush: jest.fn(async () => {}),
  })),
}));

// info mock FunctionSpanExporter（类名是 FunctionSpanExporter，文件名是 FuncSpanExporter）
jest.mock('../../traceCore/exporters/FuncSpanExporter', () => ({
  FunctionSpanExporter: jest.fn().mockImplementation(() => ({
    export: jest.fn(),
    shutdown: jest.fn(async () => {}),
  })),
}));

// info mock NodeTracer（避免真实 OTel provider 全局注册）
const mockNodeTracerInit = jest.fn();
const mockNodeTracerShutdown = jest.fn(async () => {});
jest.mock('../../traceNode/nodeTracer', () => ({
  NodeTracer: {
    init: mockNodeTracerInit,
    shutdown: mockNodeTracerShutdown,
  },
}));

// info mock OTLP 摄取（避免测试启动真实 HTTP 桥）
const mockStartOtlpIngest = jest.fn(async () => true);
const mockStopOtlpIngest = jest.fn(async () => {});
jest.mock('../../../runtime/observability/ClaudeCodeOtlpIngestService', () => ({
  startClaudeCodeOtlpIngest: mockStartOtlpIngest,
  stopClaudeCodeOtlpIngest: mockStopOtlpIngest,
}));

import type { TraceStorageService } from '../../storage/TraceStorageService';
import { getNodeTraceService, resetNodeTraceService } from '../NodeTraceService';

// info 创建 TraceStorageService mock（仅 setActivated/isActivated 用于断言）
function createMockTraceStorageService(): TraceStorageService {
  return {
    setActivated: jest.fn(),
    isActivated: jest.fn().mockReturnValue(false),
  } as unknown as TraceStorageService;
}

describe('NodeTraceService', () => {
  beforeEach(() => {
    // info 重置单例确保测试隔离
    resetNodeTraceService();
    jest.clearAllMocks();
    mockIsTracePreferenceEnabled.mockReturnValue(true);
  });

  afterEach(async () => {
    // info 每个测试后 shutdown 避免单例污染
    try {
      await getNodeTraceService().shutdown();
    } catch {
      // 忽略（单例未创建时的报错）
    }
  });

  // info AC-01: init 幂等性 — 多次调用只初始化一次
  it('init 多次调用只初始化一次（幂等）', async () => {
    const mockStorage = createMockTraceStorageService();
    const service = getNodeTraceService(mockStorage);

    await service.init();
    await service.init();
    await service.init();

    expect(mockNodeTracerInit).toHaveBeenCalledTimes(1);
    expect(mockStorage.setActivated).toHaveBeenCalledWith(true);
    expect(mockStorage.setActivated).toHaveBeenCalledTimes(1);
    expect(mockStartOtlpIngest).toHaveBeenCalledWith(mockStorage);
    expect(service.isInitialized()).toBe(true);
  });

  // info AC-02: shutdown 后可重新 init — shutdown 重置状态允许重新初始化
  it('shutdown 后可重新 init', async () => {
    const mockStorage = createMockTraceStorageService();
    const service = getNodeTraceService(mockStorage);

    await service.init();
    expect(service.isInitialized()).toBe(true);

    await service.shutdown();
    expect(service.isInitialized()).toBe(false);
    expect(mockStorage.setActivated).toHaveBeenCalledWith(false);
    expect(mockNodeTracerShutdown).toHaveBeenCalled();
    expect(mockStopOtlpIngest).toHaveBeenCalled();

    await service.init();
    expect(service.isInitialized()).toBe(true);
    expect(mockNodeTracerInit).toHaveBeenCalledTimes(2);
    expect(mockStartOtlpIngest).toHaveBeenCalledTimes(2);
  });

  // info AC-03: activated 状态管理 — init 激活、shutdown 停用 traceStorage
  it('init 激活 traceStorage，shutdown 停用', async () => {
    const mockStorage = createMockTraceStorageService();
    const service = getNodeTraceService(mockStorage);

    await service.init();
    expect(mockStorage.setActivated).toHaveBeenCalledWith(true);

    await service.shutdown();
    expect(mockStorage.setActivated).toHaveBeenCalledWith(false);
  });

  // info AC-04: 偏好未启用时 init 跳过初始化（不注册 provider、不激活 storage）
  it('偏好未启用时 init 跳过初始化', async () => {
    mockIsTracePreferenceEnabled.mockReturnValue(false);
    const mockStorage = createMockTraceStorageService();
    const service = getNodeTraceService(mockStorage);

    await service.init();

    expect(mockNodeTracerInit).not.toHaveBeenCalled();
    expect(mockStorage.setActivated).not.toHaveBeenCalled();
    expect(mockStartOtlpIngest).not.toHaveBeenCalled();
    expect(service.isInitialized()).toBe(false);
  });

  // info AC-05: getNodeTraceService 首次调用未传入 storage 时抛错
  it('getNodeTraceService 首次调用未传入 storage 抛错', () => {
    expect(() => getNodeTraceService()).toThrow(
      'NodeTraceService 首次初始化需要传入 traceStorageService',
    );
  });

  // info AC-06: getNodeTraceService 后续调用复用单例
  it('getNodeTraceService 后续调用复用单例', () => {
    const mockStorage = createMockTraceStorageService();
    const service1 = getNodeTraceService(mockStorage);
    const service2 = getNodeTraceService();
    expect(service1).toBe(service2);
  });
});
