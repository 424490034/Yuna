import type { Phase } from './constants';

// info 服务状态枚举
export type ServiceState = 'created' | 'initializing' | 'ready' | 'stopping' | 'stopped' | 'error';

// info 错误处理策略
export type ErrorHandlingStrategy = 'fail-fast' | 'graceful';

// info 服务元数据（通过装饰器或 registerService 注入）
export interface ServiceMetadata {
  // info 服务名称（唯一标识）
  name: string;
  // info 服务所属阶段
  phase: Phase;
  // info 初始化优先级（值越小越优先）
  priority: number;
  // info 依赖的服务名称列表
  dependsOn: string[];
  // info 错误处理策略
  errorHandling: ErrorHandlingStrategy;
}

// info 可释放资源接口
export interface Disposable {
  dispose(): void;
}

// info 服务构造函数类型
export interface ServiceConstructor {
  new (): object;
  metadata?: ServiceMetadata;
}