/**
 * providerPlanCapMiddleware — provider 计划并发租约的模型中间件接入
 *
 * 把凭证作用域的 FIFO 并发租约以语言模型中间件形式包在真实请求派发外侧：
 * 每次生成/流式调用先占用租约槽位，流结束、取消或异常时释放；无计划上限的
 * provider 原样直通，零行为变化。租约按凭证隔离，同一凭证的在途请求受上限约束。
 */

import { createHash } from 'node:crypto';
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from 'ai';
import type { LanguageModelV3, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  createProviderPlanLane,
  resolveProviderPlanMaxInFlight,
  type ProviderPlanLane,
} from '../../core/providerPlanCapCore';

/** 计划并发租约接入所需的最小配置面 */
export interface ProviderPlanCapConfig {
  /** provider 运行时 key */
  providerKey: string;
  /** 厂商 id（可选，用于补充匹配计划登记） */
  vendorId?: string;
  /** 账户 id（凭证命名空间） */
  accountId?: string;
  /** 单凭据 API Key */
  apiKey?: string;
  /** 多凭据池（取首项做凭证指纹） */
  apiKeys?: readonly string[];
}

/** 凭证作用域租约表（进程内共享，按凭证与上限建键） */
const lanes = new Map<string, ProviderPlanLane>();

/** 解析生效计划上限（provider key 与 vendor 取更严者） */
function resolvePlanLimit(config: ProviderPlanCapConfig): number | undefined {
  const byProvider = resolveProviderPlanMaxInFlight(config.providerKey);
  const byVendor = resolveProviderPlanMaxInFlight(config.vendorId);
  if (byProvider === undefined) {
    return byVendor;
  }
  if (byVendor === undefined) {
    return byProvider;
  }
  return Math.min(byProvider, byVendor);
}

/** 凭证指纹（apiKey 的 SHA256 前 16 位；无 key 回退账户 id） */
function resolveCredentialFingerprint(config: ProviderPlanCapConfig): string {
  const keySource = config.apiKey?.trim() || config.apiKeys?.[0]?.trim();
  if (keySource) {
    return createHash('sha256').update(keySource).digest('hex').slice(0, 16);
  }
  return config.accountId?.trim() || 'nokey';
}

/** 组装凭证作用域租约键 */
function resolveLaneKey(config: ProviderPlanCapConfig, limit: number): string {
  const provider = config.providerKey.trim().toLowerCase();
  return `${provider}\u0000${resolveCredentialFingerprint(config)}\u0000${limit}`;
}

/** 取（或创建）某凭证的租约 */
function getLane(config: ProviderPlanCapConfig, limit: number): ProviderPlanLane {
  const key = resolveLaneKey(config, limit);
  const existing = lanes.get(key);
  if (existing) {
    return existing;
  }
  const created = createProviderPlanLane(limit);
  lanes.set(key, created);
  return created;
}

/**
 * 构造随流结束、取消或异常释放的包装流
 *
 * @param stream 原始模型流
 * @param release 幂等释放函数
 * @returns 释放感知的流
 */
function wrapStreamWithRelease(
  stream: ReadableStream<LanguageModelV3StreamPart>,
  release: () => void,
): ReadableStream<LanguageModelV3StreamPart> {
  const reader = stream.getReader();
  return new ReadableStream<LanguageModelV3StreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          release();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        release();
        controller.error(error);
      }
    },
    async cancel(reason) {
      release();
      await reader.cancel(reason);
    },
  });
}

/**
 * 构造计划并发中间件（生成与流式两路径均先占用租约）
 *
 * @param lane 凭证作用域租约
 * @returns 语言模型中间件
 */
function createPlanCapMiddleware(lane: ProviderPlanLane): LanguageModelMiddleware {
  return {
    specificationVersion: 'v3',
    wrapGenerate: async ({ doGenerate }) => {
      const release = await lane.acquire();
      try {
        return await doGenerate();
      } finally {
        release();
      }
    },
    wrapStream: async ({ doStream }) => {
      const release = await lane.acquire();
      let result;
      try {
        result = await doStream();
      } catch (error) {
        release();
        throw error;
      }
      return { ...result, stream: wrapStreamWithRelease(result.stream, release) };
    },
  };
}

/**
 * 用凭证计划并发租约包装语言模型
 *
 * 无计划上限、非 v3 模型或字符串模型标识时原样返回，保证无 plan 的 provider
 * 与既有调用链完全一致。
 *
 * @param model 原始语言模型
 * @param config 计划并发接入配置
 * @returns 包装后的语言模型
 */
export function wrapModelWithProviderPlanCap(
  model: LanguageModel,
  config: ProviderPlanCapConfig,
): LanguageModel {
  if (typeof model === 'string' || model.specificationVersion !== 'v3') {
    return model;
  }
  const limit = resolvePlanLimit(config);
  if (limit === undefined) {
    return model;
  }
  const lane = getLane(config, limit);
  return wrapLanguageModel({
    model: model as LanguageModelV3,
    middleware: createPlanCapMiddleware(lane),
  });
}

/** 重置租约表（测试用：清空进程内共享租约） */
export function resetProviderPlanCapLanesForTest(): void {
  lanes.clear();
}
