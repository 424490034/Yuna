// info Lifecycle 核心模块导出

export { Phase } from './constants';
export { DEFAULT_PRIORITY, DEFAULT_ERROR_STRATEGY } from './constants';

export { BaseService } from './BaseService';

export { Injectable, ServicePhase, DependsOn, registerService, getServiceMetadata } from './decorators';

export { ServiceContainer } from './ServiceContainer';

export { LifecycleManager } from './LifecycleManager';

export type { ServiceState, ErrorHandlingStrategy, ServiceMetadata, Disposable, ServiceConstructor } from './types';