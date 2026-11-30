/**
 * 主进程启动延迟模块注册表入口。
 *
 * 启动阶段只静态引入轻量依赖；下载引擎、可观测性、知识库、守护进程、托盘等
 * 重模块在清单中登记，由 main.ts 在首次使用处动态 import。类型仍通过 typeof import
 * 静态保留，产物中不会产生运行时 require。
 */
import { mainLazyModules } from './mainLazyModulesRegistry';

export { mainLazyModules };
export { loadMainLazyModuleSafely } from './mainLazyModuleDefine';
export type {
  LazyModuleLoader,
  MainLazyModule,
  MainLazyModuleFailure,
  LoadMainLazyModuleSafelyOptions,
} from './mainLazyModuleDefine';

/** 延迟模块标识 */
export type MainLazyModuleId = keyof typeof mainLazyModules;

/** 延迟模块清单条目 */
export interface MainLazyModuleManifestEntry {
  /** 模块标识 */
  id: MainLazyModuleId;
  /** 主进程原静态导入路径 */
  specifier: string;
  /** 首次使用触发点 */
  trigger: string;
}

/** 供结构用例遍历的延迟模块清单 */
export const MAIN_LAZY_MODULE_MANIFEST: readonly MainLazyModuleManifestEntry[] = (
  Object.keys(mainLazyModules) as MainLazyModuleId[]
).map((id) => ({
  id,
  specifier: mainLazyModules[id].specifier,
  trigger: mainLazyModules[id].trigger,
}));

/** 下载引擎模块类型（仅供类型引用，不产生运行时加载） */
export type Aria2ApplicationModule = typeof import('../aria2/Aria2Application');

/** 已加载的下载引擎模块引用，供同步配置提供器读取 */
let loadedAria2ApplicationModule: Aria2ApplicationModule | null = null;

/** 获取已加载的下载引擎模块；未加载时返回 null */
export const getLoadedAria2Application =
  (): Aria2ApplicationModule | null => loadedAria2ApplicationModule;

/** 确保下载引擎模块已加载（复用缓存 Promise），加载失败返回 null */
export const ensureAria2ApplicationLoaded =
  async (): Promise<Aria2ApplicationModule | null> => {
    try {
      const module = await mainLazyModules.aria2Application.load();
      loadedAria2ApplicationModule = module;
      return module;
    } catch {
      return null;
    }
  };

