/**
 * Predict 宿主服务核心：组合本地预测器、可选本地 daemon 与历史增量摄取。
 * 默认关闭且仅本地运行，启动必须显式调用，不包含 UI 或网络能力。
 */

import {
  connectPredictDaemonClient,
  type PredictDaemonClient,
} from './predictDaemonClientCore';
import { startPredictDaemon, type PredictDaemon } from './predictDaemonCore';
import { completePredict, feedbackPredict, syncPredict } from './predictServiceOpsCore';
import { buildPredictServiceStatus } from './predictServiceStatusCore';
import { errorMessage, fail, type PredictOperationContext } from './predictServiceSupportCore';
import { NgramPredictor } from './ngramPredictCore';
import type { NgramPredictorOptions } from './ngramPredictTypes';
import {
  resolvePredictPolicy,
  type PredictPolicy,
  type PredictPolicyOverrides,
} from './predictPolicyCore';
import type {
  PredictCompleteInput,
  PredictCompleteResult,
  PredictConfigureResult,
  PredictFeedbackInput,
  PredictFeedbackResult,
  PredictHistoryIngestSummary,
  PredictService,
  PredictServiceFailure,
  PredictServiceMode,
  PredictServiceOptions,
  PredictStartResult,
  PredictStopResult,
  PredictSyncInput,
  PredictSyncResult,
} from './predictServiceTypes';

export type * from './predictServiceTypes';

/**
 * 创建宿主预测服务。
 * @param options 服务选项
 * @returns 宿主服务实例
 */
export function createPredictService(options: PredictServiceOptions = {}): PredictService {
  /** 当前生效策略 */
  let policy: PredictPolicy = options.policy ?? resolvePredictPolicy();
  /** 预测器构造选项 */
  const predictorOptions: Omit<NgramPredictorOptions, 'enabled'> = options.predictor ?? {};
  /** 是否走本地 daemon */
  const useDaemon = options.useDaemon === true;
  /** 时间源 */
  const now = options.now ?? Date.now;
  /** 历史来源配置 */
  const history = options.history;
  /** 当前预测器 */
  let predictor: NgramPredictor | null = null;
  /** 当前 daemon 句柄 */
  let daemon: PredictDaemon | null = null;
  /** 当前 daemon 客户端 */
  let client: PredictDaemonClient | null = null;
  /** 当前运行模式 */
  let mode: PredictServiceMode = 'stopped';
  /** 启动时刻 */
  let startedAt = 0;
  /** 最近一次历史摄取摘要 */
  let lastIngest: PredictHistoryIngestSummary | null = null;

  /**
   * 构造服务状态快照。
   * @returns 服务状态
   */
  const status = () =>
    buildPredictServiceStatus({
      policy,
      predictor,
      daemon,
      mode,
      startedAt,
      now,
      history,
      lastIngest,
    });

  /**
   * 显式启动服务。
   * @returns 启动结果
   */
  const start = async (): Promise<PredictStartResult> => {
    if (mode !== 'stopped') {
      return { ok: true, status: status() };
    }
    if (!policy.enabled) {
      return fail('disabled', 'predict policy is disabled; explicit enable is required');
    }
    /** 待接入的预测器 */
    const created = new NgramPredictor({ ...predictorOptions, enabled: true });
    try {
      if (useDaemon) {
        daemon = await startPredictDaemon({ policy, predictor: created, endpoint: options.endpoint, now });
        client = await connectPredictDaemonClient({
          endpoint: daemon.endpoint,
          requestTimeoutMs: policy.timeoutMs + 500,
        });
        mode = 'daemon';
      } else {
        mode = 'local';
      }
      predictor = created;
      startedAt = now();
      return { ok: true, status: status() };
    } catch (error) {
      if (client) {
        client.close();
        client = null;
      }
      if (daemon) {
        await daemon.stop().catch(() => undefined);
        daemon = null;
      }
      predictor = null;
      mode = 'stopped';
      return fail('engine-error', errorMessage(error));
    }
  };

  /**
   * 停止服务并回收资源。
   * @returns 停止结果
   */
  const stop = async (): Promise<PredictStopResult> => {
    if (mode === 'stopped') {
      return { ok: true, status: status() };
    }
    /** 停止过程中的失败 */
    let failure: PredictServiceFailure | null = null;
    if (client) {
      client.close();
      client = null;
    }
    if (daemon) {
      try {
        await daemon.stop();
      } catch (error) {
        failure = fail('engine-error', errorMessage(error));
      }
      daemon = null;
    }
    if (predictor) {
      try {
        predictor.persist();
      } catch (error) {
        failure ??= fail('engine-error', errorMessage(error));
      }
    }
    predictor = null;
    mode = 'stopped';
    startedAt = 0;
    return failure ?? { ok: true, status: status() };
  };

  /**
   * 构造运行态操作上下文。
   * @returns 操作上下文（未运行时为 null）
   */
  const operationContext = (): PredictOperationContext | null => {
    if (!predictor || mode === 'stopped') {
      return null;
    }
    return {
      policy,
      predictor,
      mode,
      client,
      history,
      recordIngest: (summary) => {
        lastIngest = summary;
      },
    };
  };

  /**
   * 请求补全。
   * @param input 补全入参
   * @returns 补全结果
   */
  const complete = async (input: PredictCompleteInput): Promise<PredictCompleteResult> => {
    /** 运行态上下文 */
    const context = operationContext();
    if (!context) {
      return fail('not-running', 'predict service is not running; call start() first');
    }
    return completePredict(context, input);
  };

  /**
   * 提交接受或拒绝反馈。
   * @param input 反馈入参
   * @returns 反馈结果
   */
  const feedback = async (input: PredictFeedbackInput): Promise<PredictFeedbackResult> => {
    /** 运行态上下文 */
    const context = operationContext();
    if (!context) {
      return fail('not-running', 'predict service is not running; call start() first');
    }
    return feedbackPredict(context, input);
  };

  /**
   * 同步内联文本并增量摄取历史来源。
   * @param input 同步入参
   * @returns 同步结果
   */
  const sync = async (input: PredictSyncInput = {}): Promise<PredictSyncResult> => {
    /** 运行态上下文 */
    const context = operationContext();
    if (!context) {
      return fail('not-running', 'predict service is not running; call start() first');
    }
    return syncPredict(context, input);
  };

  /**
   * 在停止状态更新策略。
   * @param overrides 策略覆盖项
   * @returns 配置结果
   */
  const configure = (overrides: PredictPolicyOverrides): PredictConfigureResult => {
    if (mode !== 'stopped') {
      return fail('invalid-state', 'predict service must be stopped before reconfiguration');
    }
    /** 合并后的覆盖项 */
    const merged: PredictPolicyOverrides = {
      enabled: overrides.enabled ?? policy.enabled,
      method: overrides.method ?? policy.method,
      timeoutMs: overrides.timeoutMs ?? policy.timeoutMs,
      maxTokens: overrides.maxTokens ?? policy.maxTokens,
      maxContextChars: overrides.maxContextChars ?? policy.maxContextChars,
    };
    policy = resolvePredictPolicy(merged);
    return { ok: true, policy };
  };

  return { start, stop, status, complete, feedback, sync, configure };
}
