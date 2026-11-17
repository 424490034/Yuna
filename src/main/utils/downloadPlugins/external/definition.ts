import { mergeBeforeCreateEffects } from '../effectPolicy';
import type { DownloadPluginRegistry } from '../registryTypes';
import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginHook,
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginCapabilityName,
  DownloadPluginDefinition,
  DownloadPluginManifest,
  DownloadPluginNotifyEvent,
} from '../types';
import { buildDeclarativeDefinition } from './declarative';
import { createScriptPluginDefinition } from './scriptPlugin';
import type { PluginSandbox } from '../sandbox/sandboxTypes';

/** 外部插件定义参数 */
export interface ExternalDefinitionOptions {
  /** 插件包根目录 */
  packageDir: string;
  /** 外部插件根目录 */
  baseDir?: string;
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 沙箱实现 */
  sandbox?: PluginSandbox;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 时间源 */
  now?: () => number;
  /** 解析实际生效权限 */
  resolvePermissions?: (
    manifest: DownloadPluginManifest,
  ) => ReadonlyArray<DownloadPluginCapabilityName>;
}

/**
 * 合并两个创建前钩子
 * @param first 前置钩子
 * @param second 后置钩子
 * @returns 合并后的钩子
 */
const combineBeforeCreate = (
  first: BeforeCreatePluginHook | undefined,
  second: BeforeCreatePluginHook | undefined,
): BeforeCreatePluginHook | undefined => {
  if (!first) {
    return second;
  }
  if (!second) {
    return first;
  }
  return async (
    context: BeforeCreatePluginRequest,
    api: DownloadPluginApi,
  ): Promise<BeforeCreatePluginEffects | void> => {
    let current = context;
    const firstEffects = await first(current, api);
    if (firstEffects) {
      current = mergeBeforeCreateEffects(current, firstEffects);
    }
    const secondEffects = await second(current, api);
    if (secondEffects) {
      current = mergeBeforeCreateEffects(current, secondEffects);
    }
    return current === context ? undefined : current;
  };
};

/**
 * 构建外部插件定义
 * @param manifest 插件清单
 * @param options 定义参数
 * @returns 插件定义
 */
export const buildExternalPluginDefinition = (
  manifest: DownloadPluginManifest,
  options: ExternalDefinitionOptions,
): DownloadPluginDefinition => {
  const declarative =
    (manifest.rules?.length ?? 0) > 0
      ? buildDeclarativeDefinition(manifest)
      : undefined;
  const script = manifest.main
    ? createScriptPluginDefinition({
        manifest,
        packageDir: options.packageDir,
        registry: options.registry,
        sandbox: options.sandbox,
        notify: options.notify,
        now: options.now,
        resolvePermissions: options.resolvePermissions,
        baseDir: options.baseDir,
      })
    : undefined;
  return {
    manifest,
    beforeCreate: combineBeforeCreate(
      declarative?.beforeCreate,
      script?.beforeCreate,
    ),
    beforeFinalize: script?.beforeFinalize,
    afterComplete: script?.afterComplete,
    onError: script?.onError,
    commands: script?.commands,
  };
};
