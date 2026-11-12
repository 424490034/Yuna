/**
 * 会话运行轮次代次核心
 *
 * 口径：
 * - 每次轮次启动分配一个单调递增代次；
 * - 结算必须携带自己的代次，旧代次迟到结算一律丢弃；
 * - 旧会话缺少代次字段时按 0 兼容。
 */

/** 线程轮次代次状态 */
export interface RunEpochState {
  /** 当前代次（初始为 0） */
  epoch: number;
  /** 当前代次是否仍在运行 */
  running: boolean;
  /** 当前代次启动时间（未运行时为 0） */
  startedAt: number;
}

/** 创建初始代次状态 */
export function createInitialRunEpochState(): RunEpochState {
  return { epoch: 0, running: false, startedAt: 0 };
}

/**
 * 归一化代次字段（旧数据缺失或非法值按 0 兼容）
 *
 * @param value 代次原始值
 * @returns 合法非负整数代次
 */
export function normalizeRunEpoch(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return 0;
  }
  return value;
}

/**
 * 开始新轮次：代次递增并标记运行中
 *
 * @param state 当前代次状态
 * @param startedAt 启动时间
 * @returns 新代次状态
 */
export function beginRun(state: RunEpochState, startedAt: number): RunEpochState {
  return {
    epoch: normalizeRunEpoch(state.epoch) + 1,
    running: true,
    startedAt,
  };
}

/**
 * 判断代次是否为当前代次
 *
 * @param state 当前代次状态
 * @param epoch 待比较代次
 * @returns 是否命中当前代次
 */
export function isCurrentRunEpoch(state: RunEpochState, epoch: number): boolean {
  return normalizeRunEpoch(epoch) === normalizeRunEpoch(state.epoch);
}

/**
 * 结算轮次：仅当前代次可结算，旧代次迟到结算原样返回
 *
 * @param state 当前代次状态
 * @param epoch 结算所属代次
 * @returns 结算后的代次状态
 */
export function settleRun(state: RunEpochState, epoch: number): RunEpochState {
  if (!isCurrentRunEpoch(state, epoch)) {
    return state;
  }
  return {
    epoch: normalizeRunEpoch(state.epoch),
    running: false,
    startedAt: 0,
  };
}

/**
 * 判断代次是否仍在运行
 *
 * @param state 当前代次状态
 * @param epoch 待比较代次
 * @returns 当前代次是否运行中
 */
export function isRunEpochActive(state: RunEpochState, epoch: number): boolean {
  return state.running && isCurrentRunEpoch(state, epoch);
}
