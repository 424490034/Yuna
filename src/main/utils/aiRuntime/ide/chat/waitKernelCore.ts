/**
 * waitKernelCore — 等待内核统一出口。
 *
 * 等待的唤醒源集合：任务结算 / 服务结束 / 消息到达 / 等待上限 / 中止。
 * 后台任务等待与子 agent 等待共用本内核，避免两套等待语义分叉。
 * 实现在阶梯、文案、投递与执行四个子模块中，本文件只做对外导出。
 */

export * from './waitKernelLadder';
export * from './waitKernelFormat';
export * from './waitKernelDelivery';
export * from './waitKernelRun';
