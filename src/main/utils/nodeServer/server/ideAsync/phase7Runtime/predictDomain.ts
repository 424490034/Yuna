/**
 * 预测域 — 默认停止且关闭；显式启用后使用本地预测器完成补全、反馈与同步，不访问网络。
 */

import {
  createPredictService,
  type PredictService,
  type PredictServiceFailure,
} from '../../../../aiRuntime/ide/predict/predictServiceCore';
import { resolvePredictPolicy } from '../../../../aiRuntime/ide/predict/predictPolicyCore';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
  type Phase7DomainDefinition,
} from './types';
import {
  readBoundedNumber,
  readOptionalBoolean,
  readOptionalString,
  readRequiredBoolean,
  readRequiredString,
  readStringArray,
} from './support';

/** 默认停止的预测服务 */
let defaultService: PredictService | null = null;
/** 显式启动的预测服务 */
let activeService: PredictService | null = null;

/** 获取默认停止的预测服务 */
function getDefaultService(): PredictService {
  if (!defaultService) {
    defaultService = createPredictService();
  }
  return defaultService;
}

/** 获取已启动的预测服务 */
function requireActiveService(): PredictService {
  if (!activeService) {
    throw new Phase7RuntimeDomainError('denied', 'predict service is not started');
  }
  return activeService;
}

/** 把服务失败映射为结构化失败 */
function mapPredictFailure(result: PredictServiceFailure): Phase7RuntimeDomainError {
  if (
    result.reason === 'disabled'
    || result.reason === 'not-running'
    || result.reason === 'invalid-state'
  ) {
    return new Phase7RuntimeDomainError('denied', result.message);
  }
  return new Phase7RuntimeDomainError('domain-error', result.message);
}

/** 读取允许为空的文本字段 */
function readText(payload: Record<string, unknown>, key: string): string {
  /** 原始文本值 */
  const value = payload[key];
  if (typeof value !== 'string') {
    throw new Phase7RuntimeDomainError('invalid-payload', `${key} must be a string`);
  }
  return value;
}

/** 读取预测服务状态 */
function readPredictStatus(): Record<string, unknown> {
  /** 当前生效服务 */
  const service = activeService ?? getDefaultService();
  return { domain: 'predict', ...service.status() };
}

/** 显式启动预测服务 */
async function startPredict(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 显式启用标记 */
  const enabled = readOptionalBoolean(context.payload, 'enabled');
  if (enabled !== true) {
    throw new Phase7RuntimeDomainError('denied', 'explicit enable is required');
  }
  if (readOptionalBoolean(context.payload, 'network') === true) {
    throw new Phase7RuntimeDomainError('denied', 'predict does not support network access');
  }
  /** 启动策略 */
  const policy = resolvePredictPolicy({
    enabled: true,
    method: readOptionalString(context.payload, 'method'),
    timeoutMs: readBoundedNumber(context.payload, 'timeoutMs', 100, 30_000),
    maxTokens: readBoundedNumber(context.payload, 'maxTokens', 1, 1_024),
    maxContextChars: readBoundedNumber(context.payload, 'maxContextChars', 64, 16_384),
  });
  if (activeService?.status().running) {
    return { domain: 'predict', ...activeService.status() };
  }
  /** 新建的预测服务 */
  const created = createPredictService({ policy });
  /** 启动结果 */
  const result = await created.start();
  if (!result.ok) {
    throw mapPredictFailure(result);
  }
  activeService = created;
  return { domain: 'predict', ...result.status };
}

/** 停止预测服务 */
async function stopPredict(): Promise<Record<string, unknown>> {
  if (!activeService) {
    return { domain: 'predict', ...getDefaultService().status() };
  }
  /** 停止结果 */
  const result = await activeService.stop();
  activeService = null;
  if (!result.ok) {
    throw mapPredictFailure(result);
  }
  return { domain: 'predict', ...result.status };
}

/** 请求补全 */
async function completePredict(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 光标前文本 */
  const before = readText(context.payload, 'before');
  /** 已输入前缀 */
  const prefix = readRequiredString(context.payload, 'prefix');
  /** 指定引擎 */
  const method = readOptionalString(context.payload, 'method');
  /** 最大令牌数 */
  const maxTokens = readBoundedNumber(context.payload, 'maxTokens', 1, 1_024);
  /** 补全结果 */
  const result = await requireActiveService().complete({
    before,
    prefix,
    ...(method === undefined ? {} : { method }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
  });
  if (!result.ok) {
    throw mapPredictFailure(result);
  }
  return { domain: 'predict', suggestion: result.suggestion, mode: result.mode };
}

/** 提交接受或拒绝反馈 */
async function feedbackPredict(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 光标前文本 */
  const before = readText(context.payload, 'before');
  /** 建议词 */
  const suggestion = readRequiredString(context.payload, 'suggestion');
  /** 是否接受 */
  const accepted = readRequiredBoolean(context.payload, 'accepted');
  /** 反馈结果 */
  const result = await requireActiveService().feedback({ before, suggestion, accepted });
  if (!result.ok) {
    throw mapPredictFailure(result);
  }
  return { domain: 'predict', stats: result.stats };
}

/** 同步内联文本 */
async function syncPredict(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 内联文本 */
  const texts = readStringArray(context.payload, 'texts');
  /** 历史摄取开关 */
  const ingestHistory = readOptionalBoolean(context.payload, 'ingestHistory');
  /** 同步结果 */
  const result = await requireActiveService().sync({
    ...(texts === undefined ? {} : { texts }),
    ...(ingestHistory === undefined ? {} : { ingestHistory }),
  });
  if (!result.ok) {
    throw mapPredictFailure(result);
  }
  return {
    domain: 'predict',
    ingested: result.ingested,
    skipped: result.skipped,
    truncated: result.truncated,
    sources: result.sources,
    stats: result.stats,
  };
}

/** 预测域动作表（status 与 health 同口径） */
const predictActions: Record<string, Phase7DomainAction> = {
  status: readPredictStatus,
  health: readPredictStatus,
  start: startPredict,
  stop: stopPredict,
  complete: completePredict,
  feedback: feedbackPredict,
  sync: syncPredict,
};

/** 预测域定义 */
export const predictDomain: Phase7DomainDefinition = { actions: predictActions };
