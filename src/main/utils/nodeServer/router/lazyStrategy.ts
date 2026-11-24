// info 路由懒加载策略表：启动期只挂轻量处理器，重路由组首次命中时才加载

/** 懒加载组返回的处理器映射 */
export type LazyHandlerMap = Record<string, unknown>;

/** 懒加载组处理器工厂 */
export type LazyHandlerLoader = () => Promise<LazyHandlerMap>;

/** 懒加载路由组定义 */
export type LazyRouterGroup = {
  /** 组唯一名，重复注册时按名去重 */
  name: string;
  /** 按路由枚举键名判定归属 */
  matchKey: (key: string) => boolean;
  /** 首次命中时加载组内处理器 */
  load: LazyHandlerLoader;
};

/** 创建懒加载策略表的入参 */
export type LazyStrategyOptions = {
  /** 启动期直接可用的轻量处理器 */
  eager: Record<string, unknown>;
  /** 重路由组定义 */
  groups: LazyRouterGroup[];
  /** 路由枚举键值对，键名用于分组匹配，值为真实 URL */
  urlEntries: ReadonlyArray<readonly [string, string]>;
};

/** 懒加载策略表类型 */
export type LazyStrategyPattern = Record<string, unknown>;

/** 判断值是否为可调用函数 */
const isCallable = (
  value: unknown,
): value is (...args: unknown[]) => unknown => typeof value === 'function';

/** 判断对象是否自持有指定属性 */
const hasOwn = (target: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);

// info 创建懒加载策略表
export const createLazyStrategyPattern = (
  options: LazyStrategyOptions,
): LazyStrategyPattern => {
  const { eager, groups, urlEntries } = options;

  // info 组名去重，保证重复注册幂等
  const groupByName = new Map<string, LazyRouterGroup>();
  groups.forEach((group) => {
    if (!groupByName.has(group.name)) {
      groupByName.set(group.name, group);
    }
  });

  // info 预计算 URL 到组映射，启动期仅做枚举键名匹配
  const groupByUrl = new Map<string, LazyRouterGroup>();
  urlEntries.forEach(([key, url]) => {
    if (hasOwn(eager, url)) {
      return;
    }

    const matched = Array.from(groupByName.values()).find((group) =>
      group.matchKey(key),
    );

    if (matched) {
      groupByUrl.set(url, matched);
    }
  });

  // info 每组加载 Promise，并发首命中共享同一次加载
  const groupLoadPromises = new Map<string, Promise<LazyHandlerMap>>();
  // info 已加载组处理器映射
  const loadedHandlers = new Map<string, LazyHandlerMap>();
  // info URL 对应包装函数缓存，避免重复创建闭包
  const wrapperCache = new Map<string, (...args: unknown[]) => Promise<unknown>>();

  // info 加载指定组，成功缓存、失败移除以便重试
  const loadGroupOnce = (group: LazyRouterGroup): Promise<LazyHandlerMap> => {
    const loaded = loadedHandlers.get(group.name);
    if (loaded) {
      return Promise.resolve(loaded);
    }

    const existing = groupLoadPromises.get(group.name);
    if (existing) {
      return existing;
    }

    const task = group
      .load()
      .then((map) => {
        loadedHandlers.set(group.name, map);
        return map;
      })
      .catch((error: unknown) => {
        groupLoadPromises.delete(group.name);
        throw error;
      });

    groupLoadPromises.set(group.name, task);

    return task;
  };

  // info 加载组并调用对应 URL 处理器
  const invokeLazy = async (
    url: string,
    group: LazyRouterGroup,
    args: unknown[],
  ): Promise<unknown> => {
    const map = await loadGroupOnce(group);
    const handler = map[url];

    if (!isCallable(handler)) {
      return undefined;
    }

    return handler(...args);
  };

  // info 获取并缓存 URL 包装函数
  const getWrapper = (
    url: string,
    group: LazyRouterGroup,
  ): ((...args: unknown[]) => Promise<unknown>) => {
    const cached = wrapperCache.get(url);
    if (cached) {
      return cached;
    }

    const wrapper = (...args: unknown[]) => invokeLazy(url, group, args);
    wrapperCache.set(url, wrapper);

    return wrapper;
  };

  // info 以启动期处理器为基座，未命中时按需返回懒加载包装函数
  return new Proxy(eager, {
    get: (target, prop, receiver) => {
      if (typeof prop !== 'string') {
        return Reflect.get(target, prop, receiver);
      }

      if (hasOwn(target, prop)) {
        return Reflect.get(target, prop, receiver);
      }

      const group = groupByUrl.get(prop);
      if (!group) {
        return undefined;
      }

      return getWrapper(prop, group);
    },
  });
};
