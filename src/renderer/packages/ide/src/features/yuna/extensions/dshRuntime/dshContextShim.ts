/**
 * dshContextShim — DSH 客户端 ctx 服务的宿主桥（渲染层）。
 *
 * DSH 插件 client bundle 导出 {apply, inject, name}，宿主调用 apply(ctx) 注入
 * cordis 风格服务。inject 清单是硬门禁（缺失则 apply 不执行），本模块为 bundle
 * 消费面提供全套 ctx：slots / locale / remote / commandUi / effect / provide / get。
 *
 * 桥接口径：
 *   - ctx.slots.register 的 dsh 槽位名经 pluginSlotAliasMap 映射进宿主注册表
 *   - ctx.slots.inject 简化为「声明即回调」（DSH 原语义是等待宿主声明该槽位）
 *   - ctx.remote.commands.execute 经窗口自定义事件桥接到宿主输入框（见 usePluginSlashCommandBridge）
 *   - 软依赖服务（sessions/sidebarRight/shortcuts/configForms 等）缺省不提供，插件自行降级
 */
import { createElement, type ComponentType } from 'react';

import { mapPluginSlotId } from '../pluginSlotAliasMap';
import {
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotRegistration,
} from '../pluginSlotsCore';

/** DSH 槽位描述符（ctx.slots.register 第一参） */
interface DshSlotDescriptor {
  /** DSH 槽位名 */
  name: string;
  /** 实例 id */
  id?: string;
  /** keyed 槽位键 */
  key?: string;
  /** 排序（order 与 priority 同义取其一） */
  order?: number;
  /** 排序优先级 */
  priority?: number;
  /** 展示名（宿主装饰位标题） */
  label?: string;
  /** 语言包（键 → 文案） */
  locale?: unknown;
  /** props 工厂（会话槽首参为 sessionId） */
  inject?: (arg?: unknown) => Record<string, unknown> | undefined;
  /** 认领选择器（本桥不消费） */
  select?: unknown;
}

/** DSH 语言包（语言键 → 条目） */
type DshLocaleDicts = Record<string, Record<string, string>>;

/** 插件斜杠命令执行事件名（remote.commands.execute 桥接） */
export const PLUGIN_SLASH_COMMAND_EVENT = 'yuna:plugin-slash-command';

/** 插件斜杠命令执行事件负载 */
export interface PluginSlashCommandDetail {
  /** 会话 id（未关联会话为 null） */
  sessionId: string | null;
  /** 命令文本（含斜杠与参数，如 `/pet <id>`） */
  text: string;
  /** 参数数组 */
  args: string[];
}

/** dsh ctx 装配结果 */
export interface DshPluginContextBundle {
  /** 可调用 apply 的 ctx 对象 */
  ctx: Record<string, unknown>;
  /** 全部资源回收函数（槽位注册 + effect） */
  disposers: Array<() => void>;
  /** 已登记的宿主槽位名（去重） */
  registeredSlots: string[];
  /** 映射不到被丢弃的 dsh 槽位名 */
  unsupportedSlots: string[];
}

/** 语言偏好：中文优先，回落英文 */
const LOCALE_FALLBACK_ORDER = ['zh', 'en'] as const;

/**
 * 执行访问回调（普通函数直调；generator 逐条驱动到完成）
 *
 * @param callback 访问回调
 */
function runAccessCallback(callback: unknown): void {
  if (typeof callback !== 'function') {
    return;
  }
  const started = (callback as () => unknown)();
  if (started && typeof (started as { next?: unknown }).next === 'function') {
    const iterator = started as { next: () => { done?: boolean } };
    let step = iterator.next();
    while (!step.done) {
      step = iterator.next();
    }
  }
}

/**
 * 创建 dsh 插件 ctx（一次激活一个实例）
 *
 * @param pluginId 插件 id（注册表归属键）
 * @returns ctx 与资源清单
 */
export function createDshPluginContext(pluginId: string): DshPluginContextBundle {
  const disposers: Array<() => void> = [];
  const registered = new Set<string>();
  const unsupported: string[] = [];
  /** 语言包仓库（命名空间 → 语言包） */
  const locales = new Map<string, DshLocaleDicts>();
  /** commandUi 装饰登记（宿主命令面未来消费） */
  const commandDecorations: Array<Record<string, unknown>> = [];
  /** DSH 右侧栏 tab 标题登记（key → title()；sidebar.right.pane.tab 注册 meta 消费） */
  const sidebarTabTitles = new Map<string, () => string>();
  /** DSH 侧栏导航行装饰（id → 图标组件与标题；main 面板 rail 入口消费） */
  const sidebarEntryDecorations = new Map<
    string,
    { component: ComponentType<Record<string, unknown>>; label?: unknown }
  >();
  /** 已注册的 main 面板（key → 注册项与重挂闭包；panellist 后到时补挂 meta） */
  const mainRegistrations = new Map<
    string,
    { registration: PluginSlotRegistration; rerender: (next: PluginSlotRegistration) => () => void }
  >();
  /** 设置分区标题登记（插件 id → label；main 面板 rail 入口标题回落用） */
  const settingsSectionLabels = new Map<string, unknown>();

  /** 资源回收（幂等包装） */
  const track = (dispose: () => void): (() => void) => {
    let done = false;
    const wrapped = (): void => {
      if (done) {
        return;
      }
      done = true;
      dispose();
    };
    disposers.push(wrapped);
    return wrapped;
  };

  /** 求 label 值：dsh 生态 label 可为字符串或 () => string（locale 绑定），取值失败回落 undefined */
  const resolveLabelValue = (label: unknown): string | undefined => {
    try {
      const value = typeof label === 'function' ? (label as () => unknown)() : label;
      return typeof value === 'string' && value.trim() ? value : undefined;
    } catch {
      return undefined;
    }
  };

  /** 从槽位描述取宿主装饰标题（label 优先；main 面板回落同插件 settings.section 的 label） */
  const resolveMetaTitle = (descriptor: DshSlotDescriptor): string | undefined => {
    const fromLabel = resolveLabelValue(descriptor.label);
    if (fromLabel) {
      return fromLabel;
    }
    if (descriptor.name === 'main') {
      return resolveLabelValue(settingsSectionLabels.get(pluginId));
    }
    if (
      descriptor.name === 'sidebar.right.pane.tab' &&
      typeof descriptor.key === 'string' &&
      sidebarTabTitles.has(descriptor.key)
    ) {
      try {
        const title = sidebarTabTitles.get(descriptor.key)?.();
        if (typeof title === 'string' && title.trim()) {
          return title;
        }
      } catch {
        // info title() 抛错时回落缺省「插件」，不阻断注册
      }
    }
    return undefined;
  };

  /** main 面板的 rail 入口图标：用 panellist 登记的图标组件现渲染一个 16px 元素 */
  const resolveMetaIcon = (descriptor: DshSlotDescriptor): unknown => {
    if (descriptor.name !== 'main') {
      return undefined;
    }
    const iconKey = typeof descriptor.key === 'string' && descriptor.key ? descriptor.key : descriptor.id;
    if (typeof iconKey !== 'string') {
      return undefined;
    }
    const decoration = sidebarEntryDecorations.get(iconKey);
    if (!decoration) {
      return undefined;
    }
    return createElement(decoration.component, { size: 16 });
  };

  /** panellist 后到时补挂 main 注册项 meta（dispose 旧注册并带 meta 重挂） */
  const patchMainRegistration = (key: string): (() => void) | null => {
    const stored = mainRegistrations.get(key);
    const decoration = sidebarEntryDecorations.get(key);
    if (!stored || !decoration) {
      return null;
    }
    const title = resolveLabelValue(decoration.label);
    const next: PluginSlotRegistration = {
      ...stored.registration,
      meta: {
        ...(title ? { title } : {}),
        icon: createElement(decoration.component, { size: 16 }),
      },
    };
    return stored.rerender(next);
  };

  /** DSH 槽位描述 → 宿主渲染器（插件组件 + 注入 props；具名函数满足 react/display-name） */
  const toRenderer = (
    descriptor: DshSlotDescriptor,
    component: ComponentType<Record<string, unknown>>,
  ) => {
    const renderDshSlot = (slotContext: PluginSlotContext): unknown => {
      const injected = descriptor.inject?.(slotContext.threadId ?? undefined) ?? {};
      return createElement(component, {
        ...injected,
        t: slotContext.t,
        threadId: slotContext.threadId,
        workspaceRoot: slotContext.workspaceRoot,
        activeWorkflowId: slotContext.activeWorkflowId,
      });
    };
    renderDshSlot.displayName = `dsh-slot(${descriptor.name ?? 'unknown'})`;
    return renderDshSlot;
  };

  /** 命令界面服务（可写属性：dsh 插件会包装 candidates 补命令行外观） */
  const commandUi: Record<string, unknown> = {
    decorate: (spec: Record<string, unknown>): (() => void) => {
      commandDecorations.push(spec);
      return () => {
        const index = commandDecorations.indexOf(spec);
        if (index >= 0) {
          commandDecorations.splice(index, 1);
        }
      };
    },
    candidates: async (): Promise<Array<Record<string, unknown>>> => [],
  };

  const ctx: Record<string, unknown> = {
    slots: {
      // info DSH inject 语义为「宿主声明该槽位后回调」；回调可为 generator（yield 逐条注册），
      //      宿主侧无声明步骤：普通回调直接执行，generator 驱动到完成
      inject: (name: string, callback: unknown): void => {
        runAccessCallback(callback);
      },
      register: (descriptor: DshSlotDescriptor, component: unknown): (() => void) => {
        const slotName = typeof descriptor?.name === 'string' ? descriptor.name : '';
        // info 设置分区标题登记：main 面板 rail 入口标题的回落来源（panellist 是 opt-in 可能不注册）
        if (slotName === 'settings.section') {
          settingsSectionLabels.set(pluginId, descriptor?.label);
        }
        // info DSH 侧栏导航行（sidebar.panellist）是 main 面板的入口装饰：不作为面板正文注册，
        //      记录图标与标题，补挂到同 key 的 main 注册项 meta 上（rail 按钮消费）
        if (slotName === 'sidebar.panellist') {
          const panellistId = typeof descriptor?.id === 'string' ? descriptor.id : '';
          if (panellistId && typeof component === 'function') {
            sidebarEntryDecorations.set(panellistId, {
              component: component as ComponentType<Record<string, unknown>>,
              label: descriptor?.label,
            });
            const patched = patchMainRegistration(panellistId);
            if (patched) {
              return track(patched);
            }
          }
          return () => undefined;
        }
        const mapped = mapPluginSlotId(slotName);
        if (!mapped) {
          unsupported.push(slotName);
          return () => undefined;
        }
        if (typeof component !== 'function') {
          unsupported.push(slotName);
          return () => undefined;
        }
        // info chain 选举语义（官方 SlotCore）：select 非空当选，空弃权（不注册不渲染）。
        //      官方 select 携带注入依赖并在依赖变化时重选；宿主无依赖解析面，取注册期一次选举
        if (typeof descriptor.select === 'function') {
          let elected: unknown;
          try {
            elected = (descriptor.select as () => unknown)();
          } catch {
            elected = undefined;
          }
          if (elected === undefined || elected === null) {
            return () => undefined;
          }
        }
        // info 官方同 cell 重复注册会抛错（same id+priority）；宿主以软告警替代抛错（崩溃隔离）
        const nextPriority = typeof descriptor.priority === 'number' ? descriptor.priority : 0;
        const nextOrder = typeof descriptor.order === 'number' ? descriptor.order : 0;
        const duplicate = pluginSlotRegistry
          .list(mapped)
          .some(
            (entry) =>
              entry.pluginId === pluginId
              && (entry.priority ?? 0) === nextPriority
              && (entry.order ?? 0) === nextOrder,
          );
        if (duplicate) {
          console.warn(
            `[dsh-slots] 插件 ${pluginId} 在槽位 ${mapped} 的 priority=${nextPriority}/order=${nextOrder} 已有注册（官方语义为冲突；本次以新注册遮蔽旧注册）`,
          );
        }
        const metaTitle = resolveMetaTitle(descriptor);
        const metaIcon = resolveMetaIcon(descriptor);
        // info 排序语义对齐官方 SlotCore：priority 缺省 0；list 的 order 为同优先级内的次级排序
        const registration: PluginSlotRegistration = {
          slotId: mapped,
          pluginId,
          priority: nextPriority,
          order: nextOrder,
          ...(metaTitle || metaIcon ? { meta: { ...(metaTitle ? { title: metaTitle } : {}), ...(metaIcon ? { icon: metaIcon } : {}) } } : {}),
          renderer: toRenderer(descriptor, component as ComponentType<Record<string, unknown>>),
        };
        const dispose = pluginSlotRegistry.register(registration);
        registered.add(mapped);
        // info main 面板可能先于 panellist 注册：记录重挂入口，panellist 后到时补挂 meta
        if (slotName === 'main') {
          const panelKey = typeof descriptor?.key === 'string' && descriptor.key ? descriptor.key : descriptor?.id;
          if (typeof panelKey === 'string' && panelKey) {
            mainRegistrations.set(panelKey, {
              registration,
              rerender: (next: PluginSlotRegistration): (() => void) => {
                dispose();
                const replaced = pluginSlotRegistry.register(next);
                registered.add(next.slotId);
                return track(replaced);
              },
            });
          }
        }
        return track(dispose);
      },
      spec: (): { kind: string } => ({ kind: 'list' }),
    },
    locale: {
      register: (namespace: string, dicts: DshLocaleDicts): void => {
        if (typeof namespace === 'string' && namespace.trim() && dicts && typeof dicts === 'object') {
          locales.set(namespace, dicts);
        }
      },
      bind: (namespace: string) => {
        const dicts = locales.get(namespace);
        return (key: string, params?: Record<string, string | number>): string => {
          if (!dicts) {
            return key;
          }
          let text: string | undefined;
          for (const lang of LOCALE_FALLBACK_ORDER) {
            const value = dicts[lang]?.[key];
            if (typeof value === 'string') {
              text = value;
              break;
            }
          }
          const template = text ?? key;
          if (!params) {
            return template;
          }
          return template.replace(/\{(\w+)\}/g, (match, name: string) =>
            name in params ? String(params[name]) : match,
          );
        };
      },
    },
    effect: (effect: () => unknown): (() => void) => {
      const dispose = effect();
      return track(typeof dispose === 'function' ? (dispose as () => void) : () => undefined);
    },
    provide: (name: string, value: unknown): void => {
      // info 宿主不消费插件 provide 的服务；登记供插件自身 provide → get 回路与调试可见
      providedServices.set(name, value);
    },
    get: (name: string): unknown => {
      if (name === 'commandUi') {
        return commandUi;
      }
      // info locale 与 ctx.locale 同一实例（官方 dsh-client-locale 语义）
      if (name === 'locale') {
        return ctx.locale;
      }
      // info 插件自提供服务回查（cordis 语义：provide 后 get 可取回）
      if (providedServices.has(name)) {
        return providedServices.get(name);
      }
      if (name === 'sidebarRightTabs') {
        // info DSH 右侧栏 tab 注册表最小实现：登记标题供槽位 meta 消费，面板渲染走宿主 Outlet
        return {
          register: (definition: Record<string, unknown>): (() => void) => {
            const id = typeof definition?.id === 'string' ? definition.id : '';
            const title = definition?.title;
            if (id && typeof title === 'function') {
              sidebarTabTitles.set(id, title as () => string);
            }
            return () => {
              sidebarTabTitles.delete(id);
            };
          },
        };
      }
      if (name === 'sidebarRight') {
        // info 打开 tab 的宿主动作暂为降级空实现（快捷键触发无跳转，tab 手动切换可用）
        return { openTab: (): void => undefined };
      }
      // info 其余软依赖（sessions/uiWorkspace/shortcuts/configForms 等）缺省不提供
      return undefined;
    },
    remote: {
      commands: {
        execute: (sessionId: string | null, text: string, args: string[]): null => {
          // info 桥接：经窗口事件转交宿主输入框执行斜杠命令（usePluginSlashCommandBridge 消费）
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent(PLUGIN_SLASH_COMMAND_EVENT, {
                detail: { sessionId: sessionId ?? null, text, args: args ?? [] } satisfies PluginSlashCommandDetail,
              }),
            );
          }
          return null;
        },
      },
    },
    commandUi,
    // info remoteAccess.whenAccess（官方 api-remotes 面）：官方语义为「Host 服务该命名空间期间
    //      生效」；本宿主恒服务所有命名空间，按 slots.inject 同口径立即执行
    remoteAccess: {
      whenAccess: (name: string, callback: unknown): void => {
        runAccessCallback(callback);
      },
    },
    connection: {},
    logger: {
      warn: (...parts: unknown[]): void => console.warn(...parts),
      info: (...parts: unknown[]): void => console.info(...parts),
      error: (...parts: unknown[]): void => console.error(...parts),
    },
  };

  return {
    ctx,
    disposers,
    // info 动态视图：apply 执行后注册的槽位实时可见（勿在返回时快照）
    get registeredSlots(): string[] {
      return [...registered];
    },
    unsupportedSlots: unsupported,
  };
}

/** 插件 provide 登记表（进程级，调试可见） */
const providedServices = new Map<string, unknown>();

/** 读取插件 provide 登记表（宿主排查用） */
export function listProvidedServices(): ReadonlyMap<string, unknown> {
  return providedServices;
}
