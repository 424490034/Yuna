/**
 * pluginSlotsCore — 插件 UI 槽位系统（渲染层纯核心，无 DOM 依赖）。
 *
 * 作用：让插件把 UI 挂到 IDE 的固定扩展点（槽位），而不必改动 IDE 页面代码：
 *   1. `SlotMap` 声明每个槽位的 id 与标准 props（类型层可扩展合并）
 *   2. 注册表按槽位收集插件贡献，按优先级排序，支持注销
 *   3. 标准 props（槽位上下文）由宿主统一注入，插件组件只需消费
 *
 * 约束：
 *   - 本模块不触碰 DOM、不加载远程代码（加载由 pluginClientLoader 负责）
 *   - 注册顺序稳定：同优先级按注册先后，保证渲染结果可预测
 */

/** 槽位标准 props：宿主注入的会话上下文（插件组件按需取用） */
export interface PluginSlotContext {
  /** 当前会话（线程）id（无会话为 null） */
  threadId: string | null;
  /** 当前工作区根目录（未打开为 null） */
  workspaceRoot: string | null;
  /** 当前会话激活的工作流 id（无激活为 null） */
  activeWorkflowId: string | null;
  /** 宿主提供的中文文案读取函数（插件自定义文案自行管理） */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** 消息槽上下文：本条消息 id（仅 chat.message.after 出口注入，其余槽位为 undefined） */
  messageId?: string | null;
  /** 消息槽上下文：本条消息在会话消息序列中的下标（仅 chat.message.after 出口注入） */
  messageIndex?: number;
  /** 工具视图槽上下文：工具名（仅 chat.message.toolview 出口注入，其余槽位为 undefined） */
  toolName?: string;
  /** 工具视图槽上下文：调用参数（仅 chat.message.toolview 出口注入） */
  toolArgs?: unknown;
  /** 工具视图槽上下文：执行结果（仅 chat.message.toolview 出口注入） */
  toolResult?: unknown;
}

/** 槽位注册项 */
export interface PluginSlotRegistration {
  /** 槽位 id */
  slotId: string;
  /** 插件 id（卸载时按此回收） */
  pluginId: string;
  /** 排序优先级（数值越小越靠前；官方语义缺省 0） */
  priority?: number;
  /** 次级排序（官方 list/hoc 语义：同 priority 内按 order 升序） */
  order?: number;
  /** 插件提供的渲染组件（由插件客户端模块导出） */
  renderer: (context: PluginSlotContext) => unknown;
  /** 注册条目 id（官方 descriptor.id；settings.section.icon 按分区 id 过滤渲染） */
  entryId?: string;
  /**
   * chain 选举器（官方 descriptor.select；渲染面按出现时机传 owner 认领）
   *
   * 官方语义：select 携带注入依赖并按渲染期 owner 重选（如 shell.quota-notice 按错误码
   * 认领/弃权）。宿主不在注册期选举，由消费面调用（通用出口传 undefined，插件返回
   * 非空才渲染；专用面传真实 owner）。返回 undefined/null 视为弃权。
   */
  elect?: (owner: unknown) => unknown;
  /** 槽位附加元数据（sidebar.right.tab 的标签标题/图标等宿主装饰用） */
  meta?: PluginSlotMeta;
}

/** 槽位贡献元数据（宿主装饰位消费，渲染器本体不依赖） */
export interface PluginSlotMeta {
  /** 标签标题（sidebar.right.tab 的 tab 提示文案） */
  title?: string;
  /** 标签图标（渲染层节点，sidebar.right.tab 的 rail 按钮用） */
  icon?: unknown;
}

/** 槽位注册表对外口径 */
export interface PluginSlotRegistry {
  /**
   * 注册槽位贡献
   *
   * @param registration 注册项
   * @returns 注销函数（幂等）
   */
  register: (registration: PluginSlotRegistration) => () => void;
  /**
   * 读取某槽位的全部贡献（按优先级与注册序排序）
   *
   * @param slotId 槽位 id
   * @returns 排序后的注册项
   */
  list: (slotId: string) => PluginSlotRegistration[];
  /**
   * 按插件回收全部贡献
   *
   * @param pluginId 插件 id
   * @returns 回收条数
   */
  dispose: (pluginId: string) => number;
  /**
   * 当前注册表版本号（每次注册/注销单调递增）
   *
   * @returns 版本号
   */
  getVersion: () => number;
  /**
   * 订阅注册表变更（渲染层响应式刷新用）
   *
   * @param listener 变更回调
   * @returns 取消订阅函数
   */
  subscribe: (listener: () => void) => () => void;
}

/** 缺省优先级 */
const DEFAULT_PRIORITY = 100;

/** 单个槽位的注册项（含注册序号，用于同优先级稳定排序） */
interface SlotEntry {
  /** 注册项 */
  registration: PluginSlotRegistration;
  /** 注册序号（单调递增） */
  seq: number;
}

/**
 * 创建槽位注册表
 *
 * @returns 注册表实例
 */
export function createPluginSlotRegistry(): PluginSlotRegistry {
  const bySlot = new Map<string, SlotEntry[]>();
  let seq = 0;
  /** 注册表版本号（注册/注销时递增） */
  let version = 0;
  /** 变更订阅者 */
  const listeners = new Set<() => void>();

  /** 版本递增并广播 */
  const notify = (): void => {
    version += 1;
    for (const listener of listeners) {
      listener();
    }
  };

  /** 按优先级与次级排序稳定排序（官方语义：priority 升序，list/hoc 同级按 order，末位注册序） */
  const sortEntries = (entries: readonly SlotEntry[]): SlotEntry[] =>
    [...entries].sort((a, b) => {
      const pa = a.registration.priority ?? DEFAULT_PRIORITY;
      const pb = b.registration.priority ?? DEFAULT_PRIORITY;
      if (pa !== pb) {
        return pa - pb;
      }
      const oa = a.registration.order ?? 0;
      const ob = b.registration.order ?? 0;
      if (oa !== ob) {
        return oa - ob;
      }
      return a.seq - b.seq;
    });

  return {
    register: (registration) => {
      const slotId = registration.slotId.trim();
      if (!slotId || !registration.pluginId.trim()) {
        // info 非法注册不抛错：插件缺陷不应中断宿主渲染
        return () => undefined;
      }
      seq += 1;
      const entry: SlotEntry = { registration: { ...registration, slotId }, seq };
      const list = bySlot.get(slotId) ?? [];
      list.push(entry);
      bySlot.set(slotId, list);
      notify();
      let disposed = false;
      return () => {
        if (disposed) {
          return;
        }
        disposed = true;
        const current = bySlot.get(slotId);
        if (!current) {
          return;
        }
        const next = current.filter((item) => item !== entry);
        if (next.length === 0) {
          bySlot.delete(slotId);
        } else {
          bySlot.set(slotId, next);
        }
        notify();
      };
    },
    list: (slotId) => {
      const entries = bySlot.get(slotId.trim());
      return entries ? sortEntries(entries).map((entry) => entry.registration) : [];
    },
    dispose: (pluginId) => {
      const target = pluginId.trim();
      let removed = 0;
      for (const [slotId, entries] of [...bySlot.entries()]) {
        const kept = entries.filter((entry) => entry.registration.pluginId !== target);
        removed += entries.length - kept.length;
        if (kept.length === 0) {
          bySlot.delete(slotId);
        } else {
          bySlot.set(slotId, kept);
        }
      }
      if (removed > 0) {
        notify();
      }
      return removed;
    },
    getVersion: () => version,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 进程级槽位注册表（渲染层单例） */
export const pluginSlotRegistry = createPluginSlotRegistry();

/** 宿主内置槽位 id（插件清单声明 client.slots 时按此校验；shell.overlay 沿用 dsh 命名收编） */
export const HOST_SLOT_IDS: readonly string[] = [
  'chat.composer.above',
  'chat.composer.actions',
  'chat.model.option.label',
  'chat.message.after',
  'chat.header.right',
  'sidebar.right.tab',
  'settings.plugins.detail',
  'settings.plugins.detailActions',
  'settings.plugins.rowConfig',
  'settings.plugins.sectionIcon',
  'settings.plugins.tab',
  'shell.quotaNotice',
  'shell.overlay',
];

/** 设置分区打开请求事件（官方 sidebar.settings store seat openSection 的宿主事件桥） */
export const PLUGIN_SETTINGS_OPEN_EVENT = 'yuna:plugin-settings-open';

/** 设置分区打开请求事件负载 */
export interface PluginSettingsOpenDetail {
  /** 官方分区 id（插件 settings.section/icon 注册的 id，通常为包名） */
  sectionId: string;
}

/**
 * 解析插件声明要挂载的槽位（过滤宿主未提供的槽位）
 *
 * @param declared 插件声明的槽位 id 列表
 * @returns 可用槽位与不支持槽位
 */
export function resolveDeclaredSlots(declared: readonly string[]): {
  supported: string[];
  unsupported: string[];
} {
  const hostSlots = new Set(HOST_SLOT_IDS);
  const supported: string[] = [];
  const unsupported: string[] = [];
  for (const slotId of declared) {
    const trimmed = typeof slotId === 'string' ? slotId.trim() : '';
    if (!trimmed) {
      continue;
    }
    if (hostSlots.has(trimmed)) {
      supported.push(trimmed);
    } else {
      unsupported.push(trimmed);
    }
  }
  return { supported, unsupported };
}
