/**
 * perfCalibrationRpcProbe — 进程内 RPC 分发链路采样。
 *
 * 口径：
 * - 复用真实懒加载路由表解析请求，不启动监听端口；
 * - 处理器返回固定分页载荷，用于校验响应结构未被采样改变；
 * - 维度标签由真实路由归一化函数生成，普通与流式分别成组；
 * - 迭代次数有界，预热样本不计入统计。
 */

import {
  createLazyStrategyPattern,
  type LazyRouterGroup,
  type LazyStrategyPattern,
} from '../../../nodeServer/router/lazyStrategy';
import { measurePerfAsync } from '../perfBudgetCore';
import { buildRpcPerfDimensions, formatDimensionKey } from '../perfDimensions';
import type { CalibrationProbeResult } from './perfCalibrationTypes';

/** 普通 RPC 探针路由 */
const RPC_PROBE_URL = '/ai/sessions/list';

/** 流式 RPC 探针路由 */
const RPC_STREAM_URL = '/ai/discussion/events';

/** 路由枚举键（用于按组匹配） */
const RPC_ROUTE_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['AiSessionsList', RPC_PROBE_URL],
  ['AiDiscussionEvents', RPC_STREAM_URL],
];

/** 每个响应返回的行数 */
const RESPONSE_ROWS = 16;

/** 预热次数 */
const RPC_WARMUP = 10;

/** 分页响应形态 */
interface RpcProbeResponse {
  /** 数据行 */
  list: Array<{ id: string; title: string }>;
  /** 总数 */
  total: number;
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 构造路由表与期望响应行数 */
function buildProbeRouter(): { router: LazyStrategyPattern; rows: number } {
  const list = Array.from({ length: RESPONSE_ROWS }, (_, index) => ({
    id: `row-${index}`,
    title: `Row ${index}`,
  }));
  const handler = async (): Promise<RpcProbeResponse> => ({ list, total: list.length });
  const group: LazyRouterGroup = {
    name: 'ai',
    matchKey: (key) => key.startsWith('Ai'),
    load: async () => ({ [RPC_PROBE_URL]: handler, [RPC_STREAM_URL]: handler }),
  };
  return {
    router: createLazyStrategyPattern({
      eager: {},
      groups: [group],
      urlEntries: RPC_ROUTE_KEYS,
    }),
    rows: list.length,
  };
}

/** 取出可调用的路由处理器 */
function resolveInvoker(
  router: LazyStrategyPattern,
  url: string,
): () => Promise<unknown> {
  const candidate = router[url];
  if (typeof candidate !== 'function') {
    throw new Error(`[perf-calibration] 路由未注册：${url}`);
  }
  return candidate as () => Promise<unknown>;
}

/** 校验响应结构完整 */
function assertResponse(value: unknown, rows: number, url: string): void {
  if (!isRecord(value) || !Array.isArray(value.list) || value.total !== rows) {
    throw new Error(`[perf-calibration] RPC 响应结构异常：${url}`);
  }
}

/** 单条路由采样参数 */
interface SampleRouteInput {
  /** 路由表 */
  router: LazyStrategyPattern;
  /** 路由地址 */
  url: string;
  /** 期望响应行数 */
  rows: number;
  /** 采样次数 */
  iterations: number;
}

/** 采样单条路由 */
async function sampleRoute(input: SampleRouteInput): Promise<number[]> {
  const { router, url, rows, iterations } = input;
  const invoke = resolveInvoker(router, url);
  for (let index = 0; index < RPC_WARMUP; index += 1) {
    assertResponse(await invoke(), rows, url);
  }
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const measured = await measurePerfAsync(() => invoke());
    assertResponse(measured.result, rows, url);
    samples.push(measured.durationMs);
  }
  return samples;
}

/** 构造单条路由的探针结果 */
function buildResult(probe: string, url: string, samples: number[]): CalibrationProbeResult {
  const labels = buildRpcPerfDimensions(url);
  const dimensionKey = formatDimensionKey('rpc', labels);
  if (!dimensionKey) {
    throw new Error(`[perf-calibration] RPC 维度键缺失：${url}`);
  }
  return { probe, metric: 'rpc', labels, dimensionKey, samples };
}

/**
 * 执行进程内 RPC 分发探针。
 * @param iterations 每条路由的采样次数
 * @returns 普通与流式两组探针结果
 */
export async function runRpcProbes(iterations: number): Promise<CalibrationProbeResult[]> {
  const safeIterations = Math.max(1, Math.floor(iterations));
  const { router, rows } = buildProbeRouter();
  const normal = await sampleRoute({
    router,
    url: RPC_PROBE_URL,
    rows,
    iterations: safeIterations,
  });
  const stream = await sampleRoute({
    router,
    url: RPC_STREAM_URL,
    rows,
    iterations: safeIterations,
  });
  return [
    buildResult('rpc.normal', RPC_PROBE_URL, normal),
    buildResult('rpc.stream', RPC_STREAM_URL, stream),
  ];
}
