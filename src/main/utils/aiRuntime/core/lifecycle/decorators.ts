// info 服务装饰器：用于标记服务元数据
// info 使用 Map 存储元数据，不依赖 reflect-metadata

import type { ServiceMetadata, ErrorHandlingStrategy } from './types';
import { Phase, DEFAULT_PRIORITY, DEFAULT_ERROR_STRATEGY } from './constants';

// info 元数据存储：构造函数 -> ServiceMetadata
const metadataMap = new Map<object, ServiceMetadata>();

// info 获取服务的元数据
export function getServiceMetadata(target: object): ServiceMetadata | undefined {
  return metadataMap.get(target);
}

// info 获取或创建元数据（内部工具）
function getOrCreateMetadata(target: object): ServiceMetadata {
  const existing = metadataMap.get(target);
  if (existing) {
    return existing;
  }
  const meta: ServiceMetadata = {
    name: '',
    phase: Phase.WhenReady,
    priority: DEFAULT_PRIORITY,
    dependsOn: [],
    errorHandling: DEFAULT_ERROR_STRATEGY as ErrorHandlingStrategy,
  };
  metadataMap.set(target, meta);
  return meta;
}

// info 标记服务为可注入的
// info @param name 服务名称（唯一标识）
export function Injectable(name: string): ClassDecorator {
  return (target) => {
    const meta = getOrCreateMetadata(target);
    meta.name = name;
  };
}

// info 指定服务所属阶段
// info @param phase 服务阶段
export function ServicePhase(phase: Phase): ClassDecorator {
  return (target) => {
    const meta = getOrCreateMetadata(target);
    meta.phase = phase;
  };
}

// info 声明服务依赖
// info @param deps 依赖的服务名称列表
export function DependsOn(deps: string[]): ClassDecorator {
  return (target) => {
    const meta = getOrCreateMetadata(target);
    meta.dependsOn = deps;
  };
}

// info 直接注册服务元数据（替代装饰器语法，用于不支持装饰器的环境）
export function registerService(
  target: new (...args: unknown[]) => unknown,
  metadata: Partial<ServiceMetadata>,
): void {
  const existing = metadataMap.get(target) ?? {
    name: '',
    phase: Phase.WhenReady,
    priority: DEFAULT_PRIORITY,
    dependsOn: [],
    errorHandling: DEFAULT_ERROR_STRATEGY as ErrorHandlingStrategy,
  };
  metadataMap.set(target, { ...existing, ...metadata });
}