// info 工作流任务处理器类型

import type { WorkflowJobHandler } from '../types';

// info 处理器工厂函数类型
export type JobHandlerFactory = () => WorkflowJobHandler;

// info 处理器注册表
const handlerFactories = new Map<string, JobHandlerFactory>();

// info 注册处理器工厂
export function registerHandlerFactory(type: string, factory: JobHandlerFactory): void {
  handlerFactories.set(type, factory);
}

// info 获取处理器工厂
export function getHandlerFactory(type: string): JobHandlerFactory | undefined {
  return handlerFactories.get(type);
}

// info 获取所有注册的处理器类型
export function getAllHandlerTypes(): string[] {
  return [...handlerFactories.keys()];
}

// info 清理所有处理器
export function clearHandlerFactories(): void {
  handlerFactories.clear();
}