/**
 * cordisServiceHost — 把宿主侧适配器挂载到 cordis 根 Context。
 *
 * 职责：
 *   1. 根 ctx 提供 tools / commands / skills 三个服务（插件 inject 后可读）
 *   2. 用 AsyncLocalStorage 传递"当前正在加载的插件 id"，
 *      使根级服务实例能把注册归属到正确的插件（cordis 的 ctx 继承链不携带插件标识）
 *   3. 插件卸载时按插件 id 回收其全部贡献
 *
 * 约束：服务实现按调用时的插件作用域惰性创建并缓存，避免每次注册都重建。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import type { Context } from '@deepseek-ai/cordis';

import { aiLogger } from '../../../../../logger';
import { disposeCordisContributions } from '../cordisContributionRegistry';
import { createCordisToolsService, disposeCordisTools, resetCordisTools } from './cordisToolsAdapter';
import { createCordisCommandsService, disposeCordisCommands, resetCordisCommands } from './cordisCommandsAdapter';
import {
  createCordisSkillsService,
  disposeCordisSkills,
  resetCordisSkills,
  resetCordisSkillsWorkspaceDirectory,
} from './cordisSkillsAdapter';
import { createExtensionRuntimeServices } from '../../../extensions/extRuntimeHost';
import { currentDshSessionThreadId } from './dshSessionCompat';
import { releaseCordisLlmProviderOwners, resetCordisLlmProviderOwners } from '../cordisLlmProviderOwnership';
import { getSharedPluginState } from '../../sharedPluginState';

/** 插件作用域存储与按插件服务缓存（跨 chunk 共享单例，否则作用域归属与服务实例跨副本失配） */
const serviceHostState = getSharedPluginState('cordisServiceHost.state', () => ({
  /** 插件作用域存储（值为正在加载/执行的插件 id） */
  pluginScope: new AsyncLocalStorage<{ pluginId: string }>(),
  /** 按插件 id 缓存的服务实例 */
  toolsByPlugin: new Map<string, Record<string, unknown>>(),
  commandsByPlugin: new Map<string, Record<string, unknown>>(),
  skillsByPlugin: new Map<string, Record<string, unknown>>(),
}));

/** 插件作用域存储（值为正在加载/执行的插件 id） */
const pluginScope = serviceHostState.pluginScope;

/** 插件作用域缺省标识（无法确定归属时的兜底） */
const UNKNOWN_PLUGIN_ID = '(unknown)';

/**
 * 在指定插件作用域内执行（插件加载与卸载调用必须包在这层里）
 *
 * @param pluginId 插件 id
 * @param task 待执行任务
 * @returns 任务结果
 */
export function runInPluginScope<T>(pluginId: string, task: () => T): T {
  return pluginScope.run({ pluginId }, task);
}

/**
 * 读取当前插件作用域 id（无作用域时返回 undefined）
 *
 * @returns 插件 id；不在插件作用域内返回 undefined
 */
export function getScopedPluginId(): string | undefined {
  return pluginScope.getStore()?.pluginId;
}

/**
 * 读取当前插件作用域 id
 *
 * @returns 插件 id（无作用域时返回兜底标识）
 */
export function getCurrentPluginId(): string {
  return pluginScope.getStore()?.pluginId ?? UNKNOWN_PLUGIN_ID;
}

/** 按插件 id 缓存的服务实例 */
const { toolsByPlugin, commandsByPlugin, skillsByPlugin } = serviceHostState;

/**
 * 读取（或惰性创建）当前插件作用域的 tools 服务
 *
 * @returns tools 服务对象
 */
function currentToolsService(): Record<string, unknown> {
  const pluginId = getCurrentPluginId();
  let service = toolsByPlugin.get(pluginId);
  if (!service) {
    service = createCordisToolsService(pluginId);
    toolsByPlugin.set(pluginId, service);
  }
  return service;
}

/**
 * 读取（或惰性创建）当前插件作用域的 commands 服务
 *
 * @returns commands 服务对象
 */
function currentCommandsService(): Record<string, unknown> {
  const pluginId = getCurrentPluginId();
  let service = commandsByPlugin.get(pluginId);
  if (!service) {
    service = createCordisCommandsService(pluginId);
    commandsByPlugin.set(pluginId, service);
  }
  return service;
}

/**
 * 读取（或惰性创建）当前插件作用域的 skills 服务
 *
 * @returns skills 服务对象
 */
function currentSkillsService(): Record<string, unknown> {
  const pluginId = getCurrentPluginId();
  let service = skillsByPlugin.get(pluginId);
  if (!service) {
    service = createCordisSkillsService(pluginId, (message) => aiLogger.warn(`[cordis] ${message}`));
    skillsByPlugin.set(pluginId, service);
  }
  return service;
}

/**
 * 创建按插件作用域路由的服务代理（每个方法调用时解析当前插件）
 *
 * @param resolve 服务解析函数
 * @param methodNames 需要转发的方法名
 * @returns 代理对象
 */
function createScopedProxy(
  resolve: () => Record<string, unknown>,
  methodNames: readonly string[],
): Record<string, unknown> {
  const proxy: Record<string, unknown> = {};
  for (const method of methodNames) {
    proxy[method] = (...args: unknown[]): unknown => {
      // info 作用域外调用注册类方法会产生归属 (unknown) 的孤儿贡献（插件卸载时无法回收，
      // 残留贡献在插件停用后仍可被模型调用）；此处先告警可观测，长期应挂到 fiber 归属
      if (SCOPE_REQUIRED_METHODS.has(method) && pluginScope.getStore() === undefined) {
        aiLogger.warn(
          `[cordis] "${method}" called outside plugin scope: contribution will be orphaned (owner "(unknown)", not reclaimed on unload)`,
        );
      }
      const service = resolve();
      const fn = service[method];
      if (typeof fn !== 'function') {
        throw new Error(`cordis service method "${method}" is not available`);
      }
      return (fn as (...inner: unknown[]) => unknown)(...args);
    };
  }
  return proxy;
}

/** 作用域外调用会产生孤儿贡献的注册/写入类方法 */
const SCOPE_REQUIRED_METHODS = new Set(['register', 'registerProvider', 'setExecutor', 'guard', 'registerFileReceiptResolver']);

/** tools 服务转发的方法名 */
export const LEGACY_TOOLS_METHODS = [
  'register',
  'restrict',
  'get',
  'executable',
  'resolve',
  'definitions',
  'schemas',
  'setExecutor',
  'execute',
  'guard',
  'checkGuards',
] as const;

/** commands 服务转发的方法名 */
const COMMANDS_METHODS = [
  'register',
  'list',
  'find',
  'execute',
  'registerFileReceiptResolver',
] as const;

/** skills 服务转发的方法名 */
const SKILLS_METHODS = ['register', 'registerProvider', 'list', 'snapshot', 'get'] as const;

/**
 * 在根 Context 上提供旧式宿主 tools 适配器（官方 tools 服务缺席时的回落）
 *
 * @param ctx 根 Context
 */
export function provideLegacyCordisToolsService(ctx: Context): void {
  const reflect = (ctx as unknown as { provide: (name: string, value: unknown) => unknown }).provide;
  if (typeof reflect !== 'function') {
    throw new Error('cordis context does not expose provide()');
  }
  reflect.call(ctx, 'tools', createScopedProxy(currentToolsService, LEGACY_TOOLS_METHODS));
}

/**
 * 判定根 Context 是否已提供 tools 服务
 *
 * @param ctx 根 Context
 * @returns 是否可用
 */
export function hasCordisToolsService(ctx: Context): boolean {
  const getter = (ctx as unknown as { get?: (name: string) => unknown }).get;
  if (typeof getter === 'function') {
    try {
      return getter.call(ctx, 'tools') !== undefined;
    } catch {
      // info 读取失败按未提供处理，由调用方回落旧式适配器
    }
  }
  try {
    return (ctx as unknown as Record<string, unknown>).tools !== undefined;
  } catch {
    return false;
  }
}

/** 宿主服务挂载选项 */
export interface AttachCordisServicesOptions {
  /**
   * 是否挂载旧式宿主 tools 适配器（缺省 true；bundle 行模式由官方 tools 服务接管）
   */
  legacyTools?: boolean;
  /**
   * 是否跳过自建 commands 提供（bundle 行模式官方 CommandRuntime 接管）
   *
   * 官方命令面按 scope 分层（根面 global 层 / preset 子行 scope 层），自建扁平
   * 全局表会让多 preset 各自的 `/compact` 在同一层撞名（历史事故），bundle 模式
   * 必须交官方。
   */
  skipCommands?: boolean;
  /**
   * 是否跳过自建 skills 提供（bundle 行模式官方 SkillRegistry 接管）
   *
   * preset 子行（skill-filesystem / tool-skill）按官方 SkillRegistry 契约消费
   * ctx.skills（snapshot 返回 { skills, complete }、list 接收 lookup 选项）；
   * 宿主简化适配器不满足该契约，bundle 模式必须交官方服务。
   */
  skipSkills?: boolean;
}

/**
 * 把 tools/commands/skills 服务挂到 cordis 根 Context
 *
 * @param ctx 根 Context
 * @param options 挂载选项
 */
export function attachCordisServices(ctx: Context, options: AttachCordisServicesOptions = {}): void {
  const reflect = (ctx as unknown as { provide: (name: string, value: unknown) => unknown }).provide;
  if (typeof reflect !== 'function') {
    throw new Error('cordis context does not expose provide()');
  }
  if (options.legacyTools !== false) {
    reflect.call(ctx, 'tools', createScopedProxy(currentToolsService, LEGACY_TOOLS_METHODS));
  }
  if (options.skipCommands !== true) {
    reflect.call(ctx, 'commands', createScopedProxy(currentCommandsService, COMMANDS_METHODS));
  }
  if (options.skipSkills !== true) {
    reflect.call(ctx, 'skills', createScopedProxy(currentSkillsService, SKILLS_METHODS));
  }
  // info 扩展运行时 API：后台 job / 外部子代理 / context breakdown 接到真实下游
  const extRuntime = createExtensionRuntimeServices({
    resolveExtensionId: getCurrentPluginId,
    resolveThreadId: currentDshSessionThreadId,
  });
  reflect.call(ctx, 'startAsyncJob', extRuntime.startAsyncJob);
  reflect.call(ctx, 'startAgent', extRuntime.startAgent);
  reflect.call(ctx, 'getContextBreakdown', extRuntime.getContextBreakdown);
  aiLogger.info('[cordis] services attached (tools/commands/skills/extRuntime)');
}

/**
 * 回收指定插件的全部服务贡献
 *
 * @param pluginId 插件 id
 */
export function releaseCordisPluginServices(pluginId: string): void {
  toolsByPlugin.delete(pluginId);
  commandsByPlugin.delete(pluginId);
  skillsByPlugin.delete(pluginId);
  disposeCordisTools(pluginId);
  disposeCordisCommands(pluginId);
  disposeCordisSkills(pluginId);
  disposeCordisContributions(pluginId);
  releaseCordisLlmProviderOwners(pluginId);
}

/**
 * 重置全部宿主服务状态（运行时整体关闭时调用）
 */
export function resetCordisServiceHost(): void {
  toolsByPlugin.clear();
  commandsByPlugin.clear();
  skillsByPlugin.clear();
  // info 复位适配器全局表（仅清贡献注册表会残留工具/命令/技能，重启后同名注册冲突）
  resetCordisTools();
  resetCordisCommands();
  resetCordisSkills();
  // info 技能发现目录来源同步复位，避免上一轮工作区根残留
  resetCordisSkillsWorkspaceDirectory();
  disposeCordisContributions();
  resetCordisLlmProviderOwners();
}
