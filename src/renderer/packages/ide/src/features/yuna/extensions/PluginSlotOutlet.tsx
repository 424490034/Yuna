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
 *   - scope：session 槽（isSessionScopedSlot）注入会话标准套件（threadId 已在 context）
 *
 * 口径：
 *   - 注册表为空时不渲染任何包裹元素（不产生空占位，避免布局抖动）
 *   - 有贡献时包一层 .ref-plugin-slot-scope 容器：dsh 主题令牌别名（--dsw-alias-*）在此作用域生效
 *   - 组件由插件 bundle 导出（React 从宿主模块表共享，此处仅消费其返回值）
 *   - 注册表变更经 useSyncExternalStore 响应式刷新（异步激活后无需宿主主动重渲染）
 */
import { Component, useCallback, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import {
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotRegistration,
  type PluginSlotRenderSlotProps,
  type PluginSlotStoreDeclaration,
} from '../extensions/pluginSlotsCore';

/** 单插件渲染失败的错误边界（隔离到该槽位贡献） */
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

/**
 * useStore selector hook 工厂（官方 PropsStore：组件获得 useStore(selector)）
 *
 * @param store store seat 声明
 * @returns useStore hook（selector 缺省返回全量快照）
 */
function createStoreSelectorHook(
  store: PluginSlotStoreDeclaration,
): (selector?: (snapshot: unknown) => unknown) => unknown {
  // info 官方 create() 钉住唯一存活实例：共享 handle 多次 create 同一引用
  let instance: ReturnType<PluginSlotStoreDeclaration['create']> | undefined;
  const useStore = (selector?: (snapshot: unknown) => unknown): unknown => {
    if (!instance) {
      instance = store.create();
    }
    const getSnapshot = (): unknown => {
      const snapshot = instance?.getSnapshot();
      return selector ? selector(snapshot) : snapshot;
    };
    return useSyncExternalStore(
      instance.subscribe.bind(instance),
      getSnapshot,
      getSnapshot,
    );
  };
  return useStore;
}

/** 组件入参 */
export interface PluginSlotOutletProps {
  /** 槽位 id（须为宿主内置槽位） */
  slotId: string;
  /** 槽位上下文（由宿主页面注入） */
  context: PluginSlotContext;
  /** 按插件 id 过滤：仅渲染该插件的贡献（缺省渲染全部贡献） */
  pluginId?: string;
  /** chain 选举 owner 载荷（专用认领面传入，如错误码；缺省 undefined 弃权判定） */
  owner?: unknown;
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
 * 组装单条目的增强 props（官方 ComposedProps 消费面）
 *
 * store seats → useStore；inject hooks → use<Name>；children → renderSlot/renderSlotChain。
 * 所有增强都收敛进一个对象，注入到插件渲染器的 context 上（插件组件按需取用）。
 *
 * @param params 槽位 id、注册项与基础上下文
 * @returns 增强后的上下文（原 context 浅拷贝 + 官方 seat props）
 */
function composeEntryContext(params: {
  slotId: string;
  registration: PluginSlotRegistration;
  context: PluginSlotContext;
  owner?: unknown;
}): PluginSlotContext & Partial<PluginSlotRenderSlotProps> & Record<string, unknown> {
  const { registration, context, owner } = params;
  const enhanced: PluginSlotContext & Partial<PluginSlotRenderSlotProps> & Record<string, unknown> = {
    ...context,
  };
  // info 官方 PropsRuntime：owner 载荷扁平展开进组件 props，并保留 slotOwner 兼容别名
  applyOwnerProps(enhanced, owner);
  // info 官方 PropsStore：声明 store 的条目组件获得 useStore(selector) hook
  if (registration.store) {
    enhanced.useStore = createStoreSelectorHook(registration.store);
  }
  // info 官方 InjectFace：声明 inject 的条目组件获得 use<Name> selector hooks
  //      （hooks 名表在注册期由 shim 解析存入 registration.injectHooks）
  const injectHooks = registration.injectHooks;
  if (injectHooks) {
    for (const [hookName, hookFactory] of Object.entries(injectHooks)) {
      const useNamed = (selector?: (value: unknown) => unknown): unknown => {
        const value = typeof hookFactory === 'function' ? hookFactory(context.threadId ?? undefined) : undefined;
        return selector && typeof selector === 'function' ? selector(value) : value;
      };
      enhanced[`use${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`] = useNamed;
    }
  }
  // info 官方 PropsRenderSlots：children 声明即授权（renderSlot/renderSlotChain props）
  const childNames = registration.childrenSlotNames;
  if (childNames && childNames.size > 0) {
    enhanced.renderSlot = (key: string, childOwner?: unknown): unknown => {
      const childSlotId = childNames.get(key);
      if (!childSlotId) {
        return null;
      }
      const childRegistration = pluginSlotRegistry.listSingle(childSlotId);
      if (!childRegistration) {
        return null;
      }
      try {
        return normalizeRendered(
          childRegistration.renderer(applyOwnerProps({ ...context }, childOwner)),
        );
      } catch {
        return null;
      }
    };
    enhanced.renderSlotChain = (keys: readonly string[], childOwner?: unknown): unknown => {
      for (const key of keys) {
        const childSlotId = childNames.get(key);
        if (!childSlotId) {
          continue;
        }
        const childRegistration = pluginSlotRegistry.listSingle(childSlotId);
        if (!childRegistration) {
          continue;
        }
        try {
          const elected =
            typeof childRegistration.elect === 'function' ? childRegistration.elect(childOwner) : true;
          if (elected === undefined || elected === null) {
            continue;
          }
          return normalizeRendered(
            childRegistration.renderer(applyOwnerProps({ ...context }, childOwner)),
          );
        } catch {
          continue;
        }
      }
      return null;
    };
  }
  return enhanced;
}

/**
 * 槽位渲染出口
 *
 * @param props 槽位 id、上下文、可选插件过滤与 chain owner 载荷
 * @returns 槽位内（命中过滤的）插件贡献；无贡献时为 null
 */
export function PluginSlotOutlet(props: PluginSlotOutletProps): ReactNode {
  const { slotId, context, pluginId, owner } = props;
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
    const registrations = pluginSlotRegistry.list(slotId);
    // info 按插件 id 过滤：宿主仅需展示某一插件贡献时使用（如选中插件 tab 面板）
    const matchedRegistrations =
      pluginId === undefined
        ? registrations
        : registrations.filter(
            (registration: PluginSlotRegistration) => registration.pluginId === pluginId,
          );
    if (matchedRegistrations.length === 0) {
      return null;
    }
    const kind = matchedRegistrations[0]!.kind ?? 'list';
    if (kind === 'single') {
      // info single shadowing：listSingle 取同 priority 后到者；仍过 elect 门槛与插件过滤
      const winner = pluginSlotRegistry.listSingle(slotId);
      if (!winner || (pluginId !== undefined && winner.pluginId !== pluginId)) {
        return null;
      }
      if (typeof winner.elect === 'function') {
        try {
          const elected = winner.elect(owner);
          if (elected === undefined || elected === null) {
            return null;
          }
        } catch {
          return null;
        }
      }
      const enhanced = composeEntryContext({ slotId, registration: winner, context, owner });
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
      // info chain 选举（官方选举链）：按序跑 elect，首个非空当选；fallback 兜底 / overlay 保活
      const chainReg = matchedRegistrations[0]!;
      const chainOpts = chainReg.chain;
      const fallbackRender = chainOpts?.fallback;
      const renderable: PluginSlotRegistration[] = [];
      let electedOwner: unknown = undefined;
      if (chainOpts?.fallbackOnly !== true) {
        for (const registration of matchedRegistrations) {
          if (typeof registration.elect !== 'function') {
            // info 无 elect 的 chain 条目视为常驻底座（官方 owner fallback 语义）
            renderable.push(registration);
            continue;
          }
          try {
            const elected = registration.elect(owner);
            if (elected !== undefined && elected !== null) {
              renderable.push(registration);
              electedOwner = elected;
              break;
            }
          } catch {
            // info chain 条目 elect 抛错：跳过继续（官方 chain 崩溃不弃位）
          }
        }
      }
      const nodes: ReactNode[] = [];
      const renderEntry = (registration: PluginSlotRegistration, entryOwner: unknown, key: string): ReactNode => {
        const enhanced = composeEntryContext({ slotId, registration, context, owner: entryOwner });
        return (
          <PluginSlotBoundary
            key={key}
            pluginId={registration.pluginId}
            renderer={registration.renderer}
            context={enhanced}
            // info 官方语义：chain 崩溃不弃位只上报
            abdicateOnCrash={false}
          />
        );
      };
      if (renderable.length > 0) {
        nodes.push(renderEntry(renderable[0]!, electedOwner, `${renderable[0]!.pluginId}#elected`));
      } else if (typeof fallbackRender === 'function') {
        nodes.push(
          <PluginSlotBoundary
            key="fallback"
            pluginId="host-fallback"
            renderer={() => fallbackRender(owner)}
            context={context}
            abdicateOnCrash={false}
          />,
        );
      }
      // info overlay 保活：fallback 常驻在选举结果之下（DOM 层叠由插件样式负责）
      if (chainOpts?.overlay === true && typeof fallbackRender === 'function') {
        nodes.push(
          <PluginSlotBoundary
            key="fallback-overlay"
            pluginId="host-fallback"
            renderer={() => fallbackRender(owner)}
            context={context}
            abdicateOnCrash={false}
          />,
        );
      }
      if (nodes.length === 0) {
        return null;
      }
      return <>{nodes}</>;
    }
    if (kind === 'hoc') {
      // info hoc 层叠（官方语义）：listHoc 外层到内层；逐层包装 children（至多渲染一次）
      const hocRegistrations = pluginSlotRegistry.listHoc(slotId).filter(
        (registration) => pluginId === undefined || registration.pluginId === pluginId,
      );
      if (hocRegistrations.length === 0) {
        return null;
      }
      const wrap = (index: number): ReactNode => {
        if (index >= hocRegistrations.length) {
          return null;
        }
        const registration = hocRegistrations[index]!;
        const enhanced = composeEntryContext({ slotId, registration, context, owner });
        // info hoc 组件收到 children：渲染下一层（官方 hoc 至多渲染一次 children）
        const hocRenderer = (hocContext: PluginSlotContext): unknown => {
          const element = registration.renderer(hocContext);
          if (element !== null && element !== undefined && typeof element === 'object' && 'props' in (element as Record<string, unknown>)) {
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
    // info list（缺省）与 keyed：keyed 走 listKeyed 按 cellKey shadowing（出口传 context.slotKey）
    let renderableRegistrations = matchedRegistrations;
    if (kind === 'keyed') {
      const cellKey = typeof context.slotKey === 'string' && context.slotKey ? context.slotKey : '';
      if (!cellKey) {
        return null;
      }
      const winner = pluginSlotRegistry.listKeyed(slotId, cellKey);
      renderableRegistrations = winner && (pluginId === undefined || winner.pluginId === pluginId) ? [winner] : [];
    } else {
      // info chain 之外的通用出口：带 elect 的条目按渲染期 owner 认领（官方 per-occurrence 语义）
      renderableRegistrations = matchedRegistrations.filter(
        (registration: PluginSlotRegistration): boolean => {
          if (typeof registration.elect !== 'function') {
            return true;
          }
          try {
            const elected = registration.elect(owner);
            return elected !== undefined && elected !== null;
          } catch {
            return false;
          }
        },
      );
    }
    if (renderableRegistrations.length === 0) {
      return null;
    }
    return renderableRegistrations.map((registration: PluginSlotRegistration, index: number) => {
      const enhanced = composeEntryContext({ slotId, registration, context, owner });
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
  }, [slotId, pluginId, context, owner, version, handleCrash]);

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
