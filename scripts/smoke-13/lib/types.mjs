// 13 步升级冒烟：公共类型与跳过异常

/** 步骤状态集合 */
export const STEP_STATUS = Object.freeze({
  pass: 'pass',
  fail: 'fail',
  skip: 'skip',
});

/** 跳过异常：由步骤主动抛出，携带手工确认步骤 */
export class StepSkip extends Error {
  /**
   * @param {string} message 跳过原因
   * @param {string[]} [manualSteps] 手工确认步骤
   */
  constructor(message, manualSteps = []) {
    super(message);
    this.name = 'StepSkip';
    this.manualSteps = manualSteps;
  }
}

/**
 * @typedef {Object} StepDefinition
 * @property {number} id 步骤序号
 * @property {string} name 步骤名
 * @property {(ctx: import('./context.mjs').SmokeContext) => Promise<{summary?: string, details?: string[]}>} run 执行函数
 */

/**
 * @typedef {Object} StepResult
 * @property {number} id 步骤序号
 * @property {string} name 步骤名
 * @property {'pass'|'fail'|'skip'} status 状态
 * @property {string} summary 摘要
 * @property {string[]} details 细节
 * @property {string[]} artifacts 截图/日志路径
 * @property {string[]} manualSteps 手工步骤
 * @property {string} error 错误摘要
 * @property {number} durationMs 耗时
 */
