/**
 * 主进程延迟模块定义工具：类型、Promise 缓存与登记函数。
 */
export type LazyModuleLoader<TModule> = () => Promise<TModule>;

/** 单个延迟模块描述 */
export interface MainLazyModule<TModule> {
  /** 主进程中原本的静态导入路径，供结构用例校验 */
  specifier: string;
  /** 首次使用触发点 */
  trigger: string;
  /** 加载模块，首次调用后复用同一 Promise */
  load: LazyModuleLoader<TModule>;
}

/** 延迟模块加载失败信息 */
export interface MainLazyModuleFailure {
  /** 模块标识 */
  id: string;
  /** 失败原因 */
  error: unknown;
}

/** 安全加载延迟模块的入参 */
export interface LoadMainLazyModuleSafelyOptions<TModule> {
  /** 模块标识 */
  id: string;
  /** 模块加载器 */
  load: LazyModuleLoader<TModule>;
  /** 失败回调 */
  onFailure?: (failure: MainLazyModuleFailure) => void;
}

/** 创建带 Promise 缓存的加载器，避免并发重复加载 */
const cacheModuleLoader = <TModule>(
  factory: LazyModuleLoader<TModule>,
): LazyModuleLoader<TModule> => {
  let pending: Promise<TModule> | null = null;
  return () => {
    if (!pending) {
      pending = factory();
    }
    return pending;
  };
};

/** 定义一个延迟模块 */
export const defineMainLazyModule = <TModule>(
  specifier: string,
  trigger: string,
  factory: LazyModuleLoader<TModule>,
): MainLazyModule<TModule> => ({
  specifier,
  trigger,
  load: cacheModuleLoader(factory),
});

/** 安全加载延迟模块：失败时返回 null，不阻断主流程 */
export const loadMainLazyModuleSafely = async <TModule>(
  options: LoadMainLazyModuleSafelyOptions<TModule>,
): Promise<TModule | null> => {
  try {
    return await options.load();
  } catch (error) {
    options.onFailure?.({ id: options.id, error });
    return null;
  }
};
