/**
 * PluginSlotOutlet — 槽位渲染出口（渲染层）。
 *
 * 把插件注册到某个槽位的 UI 贡献渲染出来，宿主页面只需在固定位置放一个 Outlet：
 *   <PluginSlotOutlet slotId="chat.composer.above" context={...} />
 *
 * 官方契约保持一致（dsh-client-ui-slots renderer，第四轮审计 §八 P0）：
 *   - kind 分派：single shadowing（listSingle）/ keyed（listKeyed 按 cellKey）
 *     / list（全部条目）/ chain（elect 选举 + fallback + overlay 保活）/ hoc（外层到内层包装）
 *   - store seats：声明 store → 组件 props 获得 useStore(selector) hook
 *   - inject hooks：声明 inject → 组件 props 获得 use<Name>(selector) hooks
 *   - children 声明即授权：组件 props 获得 renderSlot/renderSlotChain
 *   - 崩溃 abdicate：single/keyed/list 条目崩溃弃位（registry.abdicate），幸存者顶上；
 *     chain/hoc 崩溃仅上报不弃位（官方语义）
 *   - owner props：宿主真实 owner 载荷（如 composer 的 pendingInteraction）最后覆盖透传
 *   - scope：session 槽（isSessionScopedSlot）注入会话标准套件（threadId 已在 context）
 *
 * 口径：
 *   - 注册表为空时不渲染任何包裹元素（不产生空占位，避免布局抖动），除非显式提供 fallback
 *   - 有贡献时包一层 .ref-plugin-slot-scope 容器：dsh 主题令牌别名（--dsw-alias-*）在此作用域生效
 *   - 组件由插件 bundle 导出（React 从宿主模块表共享，此处仅消费其返回值）
 *   - 注册表变更经 useSyncExternalStore 响应式刷新（异步激活后无需宿主主动重渲染）
 */
import { Component, Fragment, useCallback, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import {
  isRenderablePluginSlotRegistration,
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotRegistration,
  type RenderablePluginSlotRegistration,
  type PluginSlotRenderSlotProps,
  type PluginSlotStoreDeclaration,
} from './pluginSlotsCore';
import { observableHook } from './dshRuntime/dshSlotBindings';

/** 单插件渲染失败的错误边界 */
interface PluginSlotBoundaryProps {
  /** 归属插件 id（定位用） */
  pluginId: string;
  /** 插件提供的渲染器 */
  renderer: (context: PluginSlotContext) => unknown;
  /** 槽位上下文 */
  context: PluginSlotContext;
  /** 崩溃弃位回调（single/keyed/list abdicate；chain/hoc 不弃位） */
  onCrash?: (registration: PluginSlotRegistration) => void;
  /** 崩溃归属注册项（abdicate 上报用） */
  registration?: PluginSlotRegistration;
  /** 是否弃位（官方：single/keyed/list 弃位，chain/hoc 只上报） */
  abdicateOnCrash: boolean;
}

/** 错误边界状态 */
interface PluginSlotBoundaryState {
  /** 是否已捕获渲染异常 */
  failed: boolean;
}

/**
 * 把插件渲染结果归一为可渲染节点
 *
 * 插件 bundle 与宿主共享 React，返回元素时可直接渲染；
 * 返回 undefined/null/boolean 时渲染为空，避免 React 抛错。
 *
 * @param rendered 插件渲染器返回值
 * @returns 可渲染节点
 */
function normalizeRendered(rendered: unknown): ReactNode {
  if (rendered === null || rendered === undefined || typeof rendered === 'boolean') {
    return null;
  }
  if (typeof rendered === 'string' || typeof rendered === 'number') {
    return rendered;
  }
  if (typeof rendered === 'object') {
    return rendered as ReactNode;
  }
  return null;
}

/**
 * 插件槽位错误边界
 *
 * 必须在边界内部调用插件渲染器：这样插件抛错发生在边界子树渲染期，
 * 由 getDerivedStateFromError 捕获，而不是在父组件的 useMemo 里炸穿宿主页面。
 */
class PluginSlotBoundary extends Component<PluginSlotBoundaryProps, PluginSlotBoundaryState> {
  /** 初始状态 */
  state: PluginSlotBoundaryState = { failed: false };

  /**
   * 捕获子树渲染异常
   *
   * @returns 捕获后固定返回失败状态
   */
  static getDerivedStateFromError(): PluginSlotBoundaryState {
    return { failed: true };
  }

  /**
   * 崩溃上报（官方 reportEntryError + abdicate 语义）
   */
  componentDidCatch(): void {
    if (this.props.abdicateOnCrash && this.props.registration) {
      this.props.onCrash?.(this.props.registration);
    }
  }

  /**
   * 渲染插件贡献；失败后不渲染任何内容
   *
   * @returns 插件节点或空
   */
  render(): ReactNode {
    if (this.state.failed) {
      return null;
    }
    try {
      return normalizeRendered(this.props.renderer(this.props.context));
    } catch {
      // info 兜底：同一次渲染内直接同步捕获，避免异常冒泡到宿主
      return null;
    }
  }
}

/** 旧兼容 store seat：每个 store 声明缓存稳定选择器 hook */
const legacyStoreHookCache = new WeakMap<PluginSlotStoreDeclaration, ReturnType<typeof observableHook>>();

/**
 * useStore selector hook 工厂（官方 PropsStore：组件获得 useStore(selector)）
 *
 * 修复点：getSnapshot 返回原始快照，selector 由 useSyncExternalStoreWithSelector 承载，
 * 避免每次 render 生成新快照引发无限重渲染。
 *
 * @param store store seat 声明
 * @returns useStore hook（selector 缺省返回全量快照）
 */
function createStoreSelectorHook(
  store: PluginSlotStoreDeclaration,
): (selector?: (snapshot: unknown) => unknown, equality?: (a: unknown, b: unknown) => boolean) => unknown {
  const cached = legacyStoreHookCache.get(store);
  if (cached) {
    return cached as (selector?: (snapshot: unknown) => unknown, equality?: (a: unknown, b: unknown) => boolean) => unknown;
  }
  // info 官方 create() 钉住唯一存活实例：共享 handle 多次 create 同一引用
  let instance: ReturnType<PluginSlotStoreDeclaration['create']> | undefined;
  /** 取/建唯一实例 */
  const getInstance = (): ReturnType<PluginSlotStoreDeclaration['create']> => {
    if (!instance) {
      instance = store.create();
    }
    return instance;
  };
  // info 稳定可观察源：subscribe/getSnapshot 闭包引用不变
  const source = {
    getSnapshot: (): unknown => getInstance().getSnapshot(),
    subscribe: (listener: () => void): (() => void) => getInstance().subscribe(listener),
  };
  const hook = observableHook(source);
  legacyStoreHookCache.set(store, hook);
  return hook as (selector?: (snapshot: unknown) => unknown, equality?: (a: unknown, b: unknown) => boolean) => unknown;
}

/** 组件入参 */
export interface PluginSlotOutletProps {
  /** 槽位 id（须为宿主内置槽位） */
  slotId: string;
  /** 槽位上下文（由宿主页面注入） */
  context: PluginSlotContext;
  /** 按插件 id 过滤：仅渲染该插件的贡献（缺省渲染全部贡献） */
  pluginId?: string;
  /** chain 选举 owner 载荷（专用认领面传入，如错误码；缺省取 ownerProps） */
  owner?: unknown;
  /** 官方 owner props：最后覆盖传入组件 props（如 {view:'summary'}、toolview 载荷） */
  ownerProps?: Record<string, unknown>;
  /** keyed 格键覆盖（缺省取 context.slotKey） */
  entryKey?: string;
  /** 仅渲染指定 entryId/cellKey 的贡献（官方 only 语义） */
  only?: string;
  /** 无贡献/全员弃权时的兜底节点（官方 fallback） */
  fallback?: ReactNode;
  /** chain 槽位渲染选项（官方 ChainRenderOpts：fallback / overlay / fallbackOnly） */
  chainOptions?: {
    /** 兜底节点（节点或按 owner 生成节点的函数） */
    fallback?: unknown;
    /** 仅渲染兜底（跳过选举） */
    fallbackOnly?: boolean;
    /** 兜底常驻保活，当选节点覆盖其上 */
    overlay?: boolean;
  };
  /** 上下文注入 hook 上下文（官方 hookContext） */
  hookContext?: unknown;
}

/** Outlet 内部通道字段（非枚举挂到 slotContext 上，不透传进组件 props） */
interface InternalSlotChannel {
  /** 子槽完整渲染器 */
  __dshRenderChildOutlet?: (
    slotId: string,
    ownerProps?: Record<string, unknown>,
    options?: { fallback?: unknown; overlay?: boolean; fallbackOnly?: boolean },
  ) => ReactNode;
  /** 官方 owner props */
  __dshOwnerProps?: Record<string, unknown>;
  /** chain 选举结果 */
  __dshMatched?: unknown;
  /** chain 是否已发生选举（区分 matched=undefined 与未选举） */
  __dshHasMatched?: boolean;
  /** hook 上下文 */
  __dshHookContext?: unknown;
}

/** 给上下文挂非枚举内部通道（对象展开不携带） */
function attachInternalChannel(
  base: PluginSlotContext,
  channel: InternalSlotChannel,
): PluginSlotContext {
  for (const [key, value] of Object.entries(channel)) {
    if (value === undefined) {
      continue;
    }
    Object.defineProperty(base, key, {
      value,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  return base;
}

/**
 * 把渲染期 owner 载荷铺到条目 props 上（官方 owner props 最后注入、覆盖同名 props）
 *
 * 同时保留 slotOwner 字段供既有 chain/hoc 消费面读取；owner 为非空普通对象时，
 * 其自身字段扁平展开为组件 props（如详情槽位的 subject）。
 *
 * @param target 待注入的目标 props 对象
 * @param owner 渲染期 owner 载荷
 * @returns 注入后的同一个目标对象
 */
function applyOwnerProps<T extends object>(
  target: T,
  owner: unknown,
): T & Record<string, unknown> {
  if (owner !== undefined && owner !== null && typeof owner === 'object' && !Array.isArray(owner)) {
    Object.assign(target, owner as Record<string, unknown>);
  }
  if (owner !== undefined) {
    (target as Record<string, unknown>).slotOwner = owner;
  }
  return target as T & Record<string, unknown>;
}

/**
 * 组装单条目的增强上下文（官方 ComposedProps 消费面）
 *
 * 说明：shim 注册的条目在 renderer（toRenderer）内完成官方 kit/inject/owner 组合，
 * 本函数只提供宿主 Outlet 的通用通道与旧兼容增强（store/injectHooks/children）。
 *
 * @param params 槽位 id、注册项、基础上下文、owner 载荷、owner props、chain matched 与 hook 上下文
 * @returns 增强后的上下文
 */
function composeEntryContext(params: {
  slotId: string;
  registration: PluginSlotRegistration;
  context: PluginSlotContext;
  owner?: unknown;
  ownerProps?: Record<string, unknown>;
  matched?: unknown;
  hasMatched?: boolean;
  entryKey?: string;
  hookContext?: unknown;
  renderChildOutlet?: InternalSlotChannel['__dshRenderChildOutlet'];
}): PluginSlotContext & Partial<PluginSlotRenderSlotProps> & Record<string, unknown> {
  const {
    registration,
    context,
    owner,
    ownerProps,
    matched,
    hasMatched,
    entryKey,
    hookContext,
    renderChildOutlet,
  } = params;
  const enhanced: PluginSlotContext & Partial<PluginSlotRenderSlotProps> & Record<string, unknown> = {
    ...context,
  };
  // info 官方 PropsRuntime：渲染期 owner 载荷扁平展开进组件 props，并保留 slotOwner 兼容别名
  applyOwnerProps(enhanced, owner);
  if (ownerProps !== undefined) {
    Object.assign(enhanced, ownerProps);
    enhanced.slotOwner = ownerProps;
  }
  // info keyed 槽上下文：本格 key 由宿主传入覆盖
  if (entryKey !== undefined) {
    enhanced.slotKey = entryKey;
  }
  // info legacy chain/hoc 载荷面（兼容旧插件读取 context.slotOwner）
  if (hasMatched) {
    enhanced.slotOwner = matched;
  }
  // info 官方 PropsStore（旧兼容面；shim 条目在 toRenderer 内部另有官方实现）
  if (registration.store) {
    enhanced.useStore = createStoreSelectorHook(registration.store);
  }
  // info 旧兼容 inject hooks 名表（shim 条目由 toRenderer 绑定 rawInject）
  const injectHooks = registration.injectHooks;
  if (injectHooks) {
    for (const [hookName, hookFactory] of Object.entries(injectHooks)) {
      /** 旧兼容 use<Name>：直接求值工厂并应用选择器 */
      const useNamed = (selector?: (value: unknown) => unknown): unknown => {
        const value =
          typeof hookFactory === 'function' ? hookFactory(context.threadId ?? undefined) : undefined;
        return selector && typeof selector === 'function' ? selector(value) : value;
      };
      enhanced[`use${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`] = useNamed;
    }
  }
  // info 旧兼容 children 渲染面（shim 条目由 toRenderer 的 kit.renderSlot 覆盖）
  const childNames = registration.childrenSlotNames;
  if (childNames && childNames.size > 0) {
    enhanced.renderSlot = (key: string, childOwner?: unknown, opts?: { fallback?: unknown }): unknown => {
      const childSlotId = childNames.get(key);
      if (!childSlotId) {
        return null;
      }
      const childOwnerProps =
        childOwner && typeof childOwner === 'object' ? (childOwner as Record<string, unknown>) : {};
      if (renderChildOutlet) {
        return renderChildOutlet(childSlotId, childOwnerProps, opts ?? {});
      }
      const childRegistration = pluginSlotRegistry.listSingle(childSlotId);
      if (!childRegistration) {
        return (opts?.fallback as ReactNode) ?? null;
      }
      try {
        return normalizeRendered(
          childRegistration.renderer(applyOwnerProps({ ...context }, childOwner)),
        );
      } catch {
        return null;
      }
    };
    enhanced.renderSlotChain = (
      keys: readonly string[],
      childOwner?: unknown,
      opts?: { fallback?: unknown; overlay?: boolean; fallbackOnly?: boolean },
    ): unknown => {
      const childOwnerProps =
        childOwner && typeof childOwner === 'object' ? (childOwner as Record<string, unknown>) : {};
      for (const key of keys) {
        const childSlotId = childNames.get(key);
        if (!childSlotId) {
          continue;
        }
        const childRegistrations = pluginSlotRegistry
          .list(childSlotId)
          .filter(isRenderablePluginSlotRegistration);
        if (childRegistrations.length === 0) {
          continue;
        }
        // info 官方 chain 语义：fallbackOnly 跳过选举，仅渲染兜底；选举仅 null 算弃权
        if (opts?.fallbackOnly !== true) {
          const childRegistration = childRegistrations[0];
          if (!childRegistration) {
            continue;
          }
          try {
            if (typeof childRegistration.elect === 'function') {
              const elected = childRegistration.elect(childOwnerProps);
              if (elected === null) {
                continue;
              }
            }
          } catch {
            continue;
          }
        } else if (renderChildOutlet) {
          return renderChildOutlet(childSlotId, childOwnerProps, opts);
        }
        if (renderChildOutlet) {
          return renderChildOutlet(childSlotId, childOwnerProps, opts ?? {});
        }
        const childRegistration = pluginSlotRegistry.listSingle(childSlotId) ?? childRegistrations[0];
        if (!childRegistration) {
          continue;
        }
        try {
          return normalizeRendered(
            childRegistration.renderer(applyOwnerProps({ ...context }, childOwner)),
          );
        } catch {
          continue;
        }
      }
      if (opts?.fallback !== undefined) {
        return opts.fallback as ReactNode;
      }
      return null;
    };
  }
  // info 官方 Outlet 内部通道（非枚举）：ownerProps 合并 chain matched（官方 {...ownerProps, matched}）
  const effectiveOwnerProps = hasMatched
    ? { ...(ownerProps ?? {}), matched }
    : ownerProps;
  // info 官方组合顺序：上下文 → owner props → matched（owner 覆盖上下文）
  if (effectiveOwnerProps) {
    Object.assign(enhanced, effectiveOwnerProps);
  }
  if (hasMatched) {
    enhanced.matched = matched;
  }
  attachInternalChannel(enhanced, {
    __dshRenderChildOutlet: renderChildOutlet,
    __dshOwnerProps: effectiveOwnerProps,
    __dshMatched: hasMatched ? matched : undefined,
    __dshHasMatched: hasMatched,
    __dshHookContext: hookContext,
  });
  return enhanced;
}

/**
 * 槽位渲染出口
 *
 * @param props 槽位 id、上下文、可选插件过滤、owner props 与 chain owner 载荷
 * @returns 槽位内（命中过滤的）插件贡献；无贡献时为 fallback 或 null
 */
export function PluginSlotOutlet(props: PluginSlotOutletProps): ReactNode {
  const { slotId, context, pluginId, owner, ownerProps, entryKey, only, fallback, chainOptions, hookContext } = props;
  // info 订阅注册表版本号：插件异步激活/注销后本出口自动刷新
  const version = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  // info 崩溃弃位回调（官方 abdicate）：single/keyed/list 条目崩溃从可见面消失
  const handleCrash = useCallback(
    (registration: PluginSlotRegistration) => {
      pluginSlotRegistry.abdicate(slotId, registration);
    },
    [slotId],
  );

  const content = useMemo(() => {
    void version;
    // info 按插件 id / only（entryId 或 cellKey）过滤贡献
    const matchedRegistrations = pluginSlotRegistry
      .list(slotId)
      .filter(isRenderablePluginSlotRegistration)
      .filter((registration) => {
        if (context.excludePluginIds?.includes(registration.pluginId)) {
          return false;
        }
        if (pluginId !== undefined && registration.pluginId !== pluginId) {
          return false;
        }
        if (only !== undefined) {
          return (registration.entryId ?? registration.cellKey) === only;
        }
        return true;
      });
    // info 子槽完整渲染器（官方 renderSlot/renderSlotChain 消费）：递归复用当前 Outlet
    const renderChildOutlet: InternalSlotChannel['__dshRenderChildOutlet'] = (
      childSlotId,
      childOwnerProps,
      options,
    ) => (
      <PluginSlotOutlet
        slotId={childSlotId}
        context={context}
        ownerProps={childOwnerProps}
        fallback={options?.fallback as ReactNode}
        chainOptions={options}
      />
    );
    if (matchedRegistrations.length === 0 && chainOptions === undefined) {
      return fallback !== undefined ? fallback : null;
    }
    const kind = matchedRegistrations[0]?.kind ?? (chainOptions !== undefined ? 'chain' : 'list');
    if (kind === 'single') {
      // info single shadowing：listSingle 取同 priority 后到者；仍过 elect 门槛与插件过滤
      const winner = pluginSlotRegistry.listSingle(slotId);
      if (
        !winner
        || (pluginId !== undefined && winner.pluginId !== pluginId)
        || context.excludePluginIds?.includes(winner.pluginId)
      ) {
        return fallback !== undefined ? fallback : null;
      }
      if (only !== undefined && (winner.entryId ?? winner.cellKey) !== only) {
        return fallback !== undefined ? fallback : null;
      }
      let matched: unknown;
      let hasMatched = false;
      if (typeof winner.elect === 'function') {
        try {
          const elected = winner.elect(owner !== undefined ? owner : ownerProps);
          if (elected === undefined || elected === null) {
            return fallback !== undefined ? fallback : null;
          }
          matched = elected;
          hasMatched = true;
        } catch {
          return fallback !== undefined ? fallback : null;
        }
      }
      const enhanced = composeEntryContext({
        slotId,
        registration: winner,
        context,
        owner,
        ownerProps,
        matched,
        hasMatched,
        entryKey,
        hookContext,
        renderChildOutlet,
      });
      return (
        <PluginSlotBoundary
          pluginId={winner.pluginId}
          renderer={winner.renderer}
          context={enhanced}
          abdicateOnCrash
          registration={winner}
          onCrash={handleCrash}
        />
      );
    }
    if (kind === 'chain') {
      // info chain 选举（官方语义）：按序跑 select，仅返回 null 视为弃权；undefined 视为命中；
      //      抛错按弃权处理；当选条目接收 {...ownerProps, matched}；overlay 常驻 fallback 锚点
      const chainReg = matchedRegistrations[0];
      const chainOpts = chainReg?.chain;
      // info 渲染选项优先（官方 renderSlot/renderSlotChain opts），注册级 chain 选项兼容保留
      const renderOpts = {
        fallback: chainOptions?.fallback !== undefined ? chainOptions.fallback : chainOpts?.fallback,
        fallbackOnly: chainOptions?.fallbackOnly ?? chainOpts?.fallbackOnly,
        overlay: chainOptions?.overlay ?? chainOpts?.overlay,
      };
      const selectOwner = owner !== undefined ? owner : ownerProps;
      let electedRegistration: RenderablePluginSlotRegistration | undefined;
      let electedMatched: unknown;
      if (renderOpts.fallbackOnly !== true) {
        for (const registration of matchedRegistrations) {
          let matched: unknown;
          if (typeof registration.elect === 'function') {
            try {
              matched = registration.elect(selectOwner);
            } catch (error) {
              // info chain 条目 select 抛错：按弃权跳过继续（官方语义）
              console.error(
                `[plugin-slots] chain 槽位 ${slotId} select 抛错（${registration.pluginId}），按弃权处理`,
                error,
              );
              continue;
            }
            if (matched === null) {
              continue;
            }
          }
          electedRegistration = registration;
          electedMatched = matched;
          break;
        }
      }
      // info 兜底节点解析：渲染选项 fallback 优先，其次注册 chain.fallback，最后 Outlet fallback prop
      let fallbackNode: ReactNode = null;
      if (typeof renderOpts.fallback === 'function') {
        try {
          const rendered = (renderOpts.fallback as (owner: unknown) => unknown)(selectOwner);
          fallbackNode = rendered as ReactNode;
        } catch (error) {
          console.error(`[plugin-slots] chain 槽位 ${slotId} fallback 渲染失败`, error);
        }
      } else if (renderOpts.fallback !== undefined) {
        fallbackNode = renderOpts.fallback as unknown as ReactNode;
      } else if (fallback !== undefined) {
        fallbackNode = fallback;
      }
      const electedNode: ReactNode = electedRegistration ? (
        <PluginSlotBoundary
          key={`${electedRegistration.pluginId}#elected`}
          pluginId={electedRegistration.pluginId}
          renderer={electedRegistration.renderer}
          context={composeEntryContext({
            slotId,
            registration: electedRegistration,
            context,
            owner,
            ownerProps,
            matched: electedMatched,
            hasMatched: true,
            entryKey,
            hookContext,
            renderChildOutlet,
          })}
          // info 官方语义：chain 崩溃不弃位只上报
          abdicateOnCrash={false}
        />
      ) : null;
      if (renderOpts.overlay === true) {
        // info 官方 overlay：fallback 锚点常驻，当选时隐藏（不卸载，保住 fallback 内部状态）
        const anchorNode = (
          <div
            key="fallback-anchor"
            className="ref-plugin-slot-chain-fallback"
            data-plugin-slot-chain-fallback={slotId}
            data-chain-overlay-fallback={slotId}
            data-hidden={electedRegistration ? 'true' : 'false'}
          >
            {fallbackNode}
          </div>
        );
        return (
          <>
            {anchorNode}
            {electedNode}
          </>
        );
      }
      if (electedNode !== null) {
        return electedNode;
      }
      if (fallbackNode !== null && fallbackNode !== undefined) {
        return <Fragment>{fallbackNode}</Fragment>;
      }
      return null;
    }
    if (kind === 'hoc') {
      // info hoc 层叠（官方语义）：listHoc 外层到内层；逐层包装 children（至多渲染一次）
      const hocSelectionKey = typeof context.slotKey === 'string' && context.slotKey
        ? context.slotKey
        : undefined;
      const hocRegistrations = pluginSlotRegistry.listHoc(slotId).filter((registration) =>
        (pluginId === undefined || registration.pluginId === pluginId)
        && !context.excludePluginIds?.includes(registration.pluginId)
        && (registration.hocKey === undefined || registration.hocKey === hocSelectionKey),
      );
      if (hocRegistrations.length === 0) {
        return fallback !== undefined ? fallback : null;
      }
      /** 逐层包装渲染（内层为 children） */
      const wrap = (index: number): ReactNode => {
        if (index >= hocRegistrations.length) {
          return fallback !== undefined ? fallback : null;
        }
        const registration = hocRegistrations[index]!;
        const enhanced = composeEntryContext({
          slotId,
          registration,
          context,
          owner,
          ownerProps,
          entryKey,
          hookContext,
          renderChildOutlet,
        });
        // info hoc 组件收到 children：渲染下一层（官方 hoc 至多渲染一次 children）
        const hocRenderer = (hocContext: PluginSlotContext): unknown => {
          const element = registration.renderer(hocContext);
          if (
            element !== null
            && element !== undefined
            && typeof element === 'object'
            && 'props' in (element as Record<string, unknown>)
          ) {
            const existing = (element as { props?: Record<string, unknown> }).props ?? {};
            return normalizeRendered({
              ...(element as Record<string, unknown>),
              props: { ...existing, children: wrap(index + 1) },
            });
          }
          return normalizeRendered(element);
        };
        return (
          <PluginSlotBoundary
            pluginId={registration.pluginId}
            renderer={hocRenderer}
            context={enhanced}
            // info 官方语义：hoc 崩溃不弃位只上报
            abdicateOnCrash={false}
          />
        );
      };
      return wrap(0);
    }
    // info list（缺省）与 keyed：keyed 走 listKeyed 按格 shadowing
    let renderableRegistrations = matchedRegistrations;
    if (kind === 'keyed') {
      const cellKey =
        entryKey
        ?? (typeof context.slotKey === 'string' && context.slotKey ? context.slotKey : '');
      if (!cellKey) {
        return fallback !== undefined ? fallback : null;
      }
      const winner = pluginSlotRegistry.listKeyed(slotId, cellKey);
      renderableRegistrations =
        winner
        && (pluginId === undefined || winner.pluginId === pluginId)
        && !context.excludePluginIds?.includes(winner.pluginId)
          ? [winner]
          : [];
      if (renderableRegistrations.length === 0) {
        return fallback !== undefined ? fallback : null;
      }
    } else {
      // info chain 之外的通用出口：带 elect 的条目按渲染期 owner 认领（官方 per-occurrence 语义）
      renderableRegistrations = matchedRegistrations.filter(
        (registration: PluginSlotRegistration): boolean => {
          if (typeof registration.elect !== 'function') {
            return true;
          }
          try {
            const elected = registration.elect(owner !== undefined ? owner : ownerProps);
            return elected !== undefined && elected !== null;
          } catch {
            return false;
          }
        },
      );
    }
    if (renderableRegistrations.length === 0) {
      return fallback !== undefined ? fallback : null;
    }
    return renderableRegistrations.map((registration: RenderablePluginSlotRegistration, index: number) => {
      const enhanced = composeEntryContext({
        slotId,
        registration,
        context,
        owner,
        ownerProps,
        entryKey,
        hookContext,
        renderChildOutlet,
      });
      return (
        // info 同一插件可对同一槽位注册多条贡献（如 dsh-pet 的 baifan+pet 两个 overlay），
        //      key 须带序位防 React 重复 key 丢弃后续贡献
        <PluginSlotBoundary
          key={`${registration.pluginId}#${index}`}
          pluginId={registration.pluginId}
          renderer={registration.renderer}
          context={enhanced}
          // info 官方 abdicate：list/keyed 条目崩溃弃位，幸存者顶上
          abdicateOnCrash
          registration={registration}
          onCrash={handleCrash}
        />
      );
    });
  }, [slotId, pluginId, context, owner, ownerProps, entryKey, only, fallback, chainOptions, hookContext, version, handleCrash]);

  if (content === null || content === undefined) {
    return null;
  }
  return (
    // info 作用域容器：dsh 令牌别名映射（--dsw-alias-*）只在该子树生效，见 styles/index.css；
    //      data-slot 与官方 SlotOutlet 锚点契约一致，供插件按槽位名定位宿主出口
    <div
      className="ref-plugin-slot-scope"
      data-slot={slotId}
      data-plugin-slot={slotId}
      data-slot-version={version}
    >
      {content}
    </div>
  );
}
/** Factory 消费入口：官方 `renderFactorySlot(name, ownerProps)` 的 React 等价出口。 */
export function PluginFactoryOutlet({
	name,
	context,
	ownerProps,
	fallback,
}: {
	readonly name: string;
	readonly context: PluginSlotContext;
	readonly ownerProps?: Record<string, unknown>;
	readonly fallback?: ReactNode;
}): ReactNode {
	const version = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	void version;
	const registration = pluginSlotRegistry.factory(name);
	if (!registration) return fallback ?? null;
	const enhanced = composeEntryContext({
		slotId: name,
		registration,
		context,
		ownerProps,
		entryKey: name,
	});
	return (
		<PluginSlotBoundary
			pluginId={registration.pluginId}
			renderer={registration.renderer}
			context={enhanced}
			abdicateOnCrash={false}
		/>
	);
}
