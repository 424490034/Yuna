/**
 * PluginSlotOutlet — 槽位渲染出口（渲染层）。
 *
 * 把插件注册到某个槽位的 UI 贡献渲染出来，宿主页面只需在固定位置放一个 Outlet：
 *   <PluginSlotOutlet slotId="chat.composer.above" context={...} />
 *
 * 口径：
 *   - 注册表为空时不渲染任何包裹元素（不产生空占位，避免布局抖动）
 *   - 有贡献时包一层 .ref-plugin-slot-scope 容器：dsh 主题令牌别名（--dsw-alias-*）在此作用域生效
 *   - 单个插件组件渲染抛错时只跳过它，带 error boundary 语义，不拖垮宿主页面
 *   - 组件由插件 bundle 导出（React 从宿主模块表共享，此处仅消费其返回值）
 *   - 注册表变更经 useSyncExternalStore 响应式刷新（异步激活后无需宿主主动重渲染）
 */
import { Component, useSyncExternalStore, type ReactNode } from 'react';

import {
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotRegistration,
} from '../extensions/pluginSlotsCore';

/** 单插件渲染失败的错误边界（隔离到该槽位贡献） */
interface PluginSlotBoundaryProps {
  /** 归属插件 id（定位用） */
  pluginId: string;
  /** 插件提供的渲染器 */
  renderer: (context: PluginSlotContext) => unknown;
  /** 槽位上下文 */
  context: PluginSlotContext;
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

/** 组件入参 */
export interface PluginSlotOutletProps {
  /** 槽位 id（须为宿主内置槽位） */
  slotId: string;
  /** 槽位上下文（由宿主页面注入） */
  context: PluginSlotContext;
  /** 按插件 id 过滤：仅渲染该插件的贡献（缺省渲染全部贡献） */
  pluginId?: string;
}

/**
 * 槽位渲染出口
 *
 * @param props 槽位 id、上下文与可选插件过滤
 * @returns 槽位内（命中过滤的）插件贡献；无贡献时为 null
 */
export function PluginSlotOutlet(props: PluginSlotOutletProps): ReactNode {
  const { slotId, context, pluginId } = props;
  // info 订阅注册表版本号：插件异步激活/注销后本出口自动刷新
  const version = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  const registrations = pluginSlotRegistry.list(slotId);
  // info 按插件 id 过滤：宿主仅需展示某一插件贡献时使用（如选中插件 tab 面板）
  const matchedRegistrations =
    pluginId === undefined
      ? registrations
      : registrations.filter((registration: PluginSlotRegistration) => registration.pluginId === pluginId);
  // info chain 选举（官方 select）：带 elect 的条目按渲染期 owner 认领；通用出口无 owner，
  //      elect 拒绝/抛错时跳过该条（专用认领面如失败横幅会传真实 owner）
  const renderableRegistrations = matchedRegistrations.filter(
    (registration: PluginSlotRegistration): boolean => {
      if (typeof registration.elect !== 'function') {
        return true;
      }
      try {
        const elected = registration.elect(undefined);
        return elected !== undefined && elected !== null;
      } catch {
        return false;
      }
    },
  );
  if (renderableRegistrations.length === 0) {
    return null;
  }
  return (
    // info 作用域容器：dsh 令牌别名映射（--dsw-alias-*）只在该子树生效，见 styles/index.css
    <div className="ref-plugin-slot-scope" data-plugin-slot={slotId} data-slot-version={version}>
      {renderableRegistrations.map((registration: PluginSlotRegistration, index: number) => (
        // info 同一插件可对同一槽位注册多条贡献（如 dsh-pet 的 baifan+pet 两个 overlay），
        //      key 须带序位防 React 重复 key 丢弃后续贡献
        <PluginSlotBoundary
          key={`${registration.pluginId}#${index}`}
          pluginId={registration.pluginId}
          renderer={registration.renderer}
          context={context}
        />
      ))}
    </div>
  );
}
