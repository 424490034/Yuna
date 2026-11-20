/**
 * 预测域 — 复用预测服务的真实状态；默认停止且策略关闭，不触发启动。
 */

import {
  createPredictService,
  type PredictService,
} from '../../../../aiRuntime/ide/predict/predictServiceCore';
import type {
  Phase7DomainAction,
  Phase7DomainDefinition,
} from './types';

/** 进程内共享的预测服务（惰性创建，默认停止） */
let service: PredictService | null = null;

/** 获取预测服务 */
function getService(): PredictService {
  if (!service) {
    service = createPredictService();
  }
  return service;
}

/** 读取预测服务状态 */
function readPredictStatus(): Record<string, unknown> {
  return { domain: 'predict', ...getService().status() };
}

/** 预测域动作表（status 与 health 同源） */
const predictActions: Record<string, Phase7DomainAction> = {
  status: readPredictStatus,
  health: readPredictStatus,
};

/** 预测域定义 */
export const predictDomain: Phase7DomainDefinition = { actions: predictActions };
