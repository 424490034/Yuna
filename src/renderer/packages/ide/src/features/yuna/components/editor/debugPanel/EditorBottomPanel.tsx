/**
 * EditorBottomPanel — 通用底部面板（PanelHost 范式）。
 *
 * 官方语义（panelPart.ts）：面板 tab 化（Problems/Output/终端/调试）+ 活动面板持久化；
 * terminal/debug 作为内置面板迁入，会话常驻挂载（切 tab 不销毁 PTY）。
 * 新增 props 均为可选：既有调用点（EditorMainPanel）零改动可编译，缺省行为不回归。
 *
 * 终端区域：多标签 / 分组 / 标签列表：
 * - 左侧终端 tab 列表：进程名/标题、活动会话指示、退出状态装饰（成功/失败）、
 *   重命名入口（右键菜单 + term:sessionRename）、关闭按钮；
 * - 右侧 pane 树：右键「右侧拆分/下方拆分」按 n-pane 拆分，sash 分隔条拖拽改比例、
 *   双击等分、方向键步进；pane 操作（取消拆分=收回单栏、关闭面板）；
 * - tab 拖拽：同 pane 内重排 / 跨 pane 移动（dnd payload 复用 x-ref-terminal-session）、
 *   拖出面板 → 打开独立终端窗口；外部会话拖入 → 收养进目标 pane；
 * - 布局持久化：pane 树 + 会话 id 列表落 localStore，会话已死时跳过该 pane。
 */

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type MouseEventHandler,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Input, Modal } from 'antd';
import type { InputRef } from 'antd';
import { PtyTerminalView } from '../PtyTerminalView';
import { openTerminalLinkInBuiltinBrowser } from '../../terminalShared/openTerminalLink';
import { NewTerminalMenu } from '../../menus/NewTerminalMenu';
import { IconCloseSmall, IconPlus } from '../../../../../../../agent-chat/src/components/common/icons';
import { PluginSlotOutlet } from '../../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { pluginSlotRegistry, resolvePluginSlotTitle } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { DebugDockPanel } from '../../debugDock/DebugDockPanel';
import { ProblemsPanel } from '../panels/ProblemsPanel';
import { OutputPanel } from '../panels/OutputPanel';
import { getAcpVisibleThreadId, subscribeAcpStream } from '../../../../../../../agent-chat/src/utils/acpStreamStore';
import {
  IDE_VIEW_ID_DEBUG,
  IDE_VIEW_ID_OUTPUT,
  IDE_VIEW_ID_PROBLEMS,
  IDE_VIEW_ID_TERMINAL,
  consumePendingIdeViewFocus,
  notifyIdeViewVisibility,
  onIdeViewFocusRequested,
} from '../../../../../../../agent-chat/src/utils/ideViewHostBridge';
import { readLocal, writeLocal } from '../../../../../../../agent-chat/src/utils/localStore';
import { PANEL_ACTIVE_TAB_KEY, PANEL_MAXIMIZED_KEY, type PanelId } from '../panels/panelRegistry';
import {
  loadEditorTerminalPaneTree,
  saveEditorTerminalPaneTree,
  editorTerminalPaneTreeStorageKey,
} from './editorTerminalStorage';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import type { EditorPtySession } from '../../../../../../../agent-chat/src/hooks/useEditorTabs';
import type { YunaFolder } from '../../../../../../../agent-chat/src/utils/workspaceFolders';
import { EDITOR_TERMINAL_H_MAX_RATIO, EDITOR_TERMINAL_H_MIN } from '../../../../../../../agent-chat/src/hooks/useEditorTabs';
import {
  appendSessionToPaneLeaf,
  equalizePaneSash,
  findPaneLeafById,
  findPaneLeafBySession,
  getPaneLeaves,
  insertPaneLeaf,
  mergeTreeToSinglePane,
  moveSessionToPane,
  reconcilePaneTree,
  reorderSessionInPane,
  setActivePaneSession,
  setPaneSashRatio,
  stepPaneSashRatio,
  type TerminalPaneLeaf,
  type TerminalPaneNode,
  type TerminalPaneTree,
  type TerminalSplitOrientation,
} from '../../terminalShared/terminalSplitLayout';
import '../../terminalShared/terminalSplitLayout.css';

/** 底栏面板 tab 模型（官方面板 id 语义） */
interface BottomPanelTab {
  /** 面板 id */
  id: string;
  /** 标题 */
  title: string;
}

/** 底栏面板入参（新增项全部可选，缺省不回归） */
export interface EditorBottomPanelProps {
  /** 国际化文案 */
  t: TFunction;
  /** 底栏高度（px） */
  heightPx: number;
  /** 拖动分隔条开始调整高度 */
  beginResize: MouseEventHandler<HTMLDivElement>;
  /** 终端会话列表 */
  sessions: EditorPtySession[];
  /** 活动终端会话 id */
  activeSessionId: string | null;
  /** 选中终端会话 */
  selectSession: (id: string) => void;
  /** 关闭某个终端会话 */
  closeSession: (id: string) => void;
  /** 新建终端 */
  appendTerminal: (opts?: { cwdRel?: string; mise?: boolean }) => void;
  /** 新建 mise 终端 */
  onNewMiseTerminal: () => void;
  /** 关闭底栏面板 */
  closePanel: () => void;
  /** 会话退出回调 */
  onSessionExit: (id: string) => void;
  /** 双击分隔条切换最大化（缺省内置自管理） */
  toggleMaximized?: () => void;
  /** 是否处于最大化态（缺省内置自管理 + 持久化） */
  maximized?: boolean;
  /** 多根 folder 列表（Problems 归属聚合；缺省不启用 Problems 面板数据） */
  folders?: YunaFolder[];
  /** 工作区路径（Problems 归属聚合） */
  workspace?: string | null;
  /** 点击问题行跳转编辑器（缺省 Problems 面板不挂载跳转） */
  onOpenProblem?: (rel: string, rootKey: string, line: number) => void;
  /**
   * 会话拖出为独立终端窗口时从面板移除该会话（可选接线；缺省时会话保留在面板列表，
   * 独立窗口经全局会话表同样可见）。
   */
  onDetachSession?: (sessionId: string) => void;
}

/** 面板 tab → 官方视图 id 映射（扩展侧 viewsService 显隐同步） */
const PANEL_TAB_VIEW_IDS: Record<PanelId, string> = {
  problems: IDE_VIEW_ID_PROBLEMS,
  output: IDE_VIEW_ID_OUTPUT,
  terminal: IDE_VIEW_ID_TERMINAL,
  debug: IDE_VIEW_ID_DEBUG,
};

/** 底部面板承载的全部官方视图 id（面板关闭时统一上报不可见） */
const BOTTOM_PANEL_VIEW_IDS: readonly string[] = [
  IDE_VIEW_ID_PROBLEMS,
  IDE_VIEW_ID_OUTPUT,
  IDE_VIEW_ID_TERMINAL,
  IDE_VIEW_ID_DEBUG,
];

/** 读取持久化的活动面板（非法值回落终端） */
function readActivePanel(): string {
  const raw = readLocal(PANEL_ACTIVE_TAB_KEY);
  return typeof raw === 'string' && raw.trim() ? raw : 'terminal';
}

/** 读取持久化的最大化态 */
function readMaximized(): boolean {
  return readLocal<boolean>(PANEL_MAXIMIZED_KEY, false) === true;
}

/** 终端会话拖拽 payload（与独立终端窗口 TerminalWindowSurface 相同） */
const TERMINAL_SESSION_DND_MIME = 'application/x-ref-terminal-session';

/** 布局持久化防抖（对应 TerminalWindowSurface 快照节流） */
const TERMINAL_PANE_TREE_SAVE_DELAY_MS = 500;

/** 拆分等待新会话创建的时效（appendTerminal 异步落会话，超时意图作废） */
const TERMINAL_SPLIT_CREATE_TTL_MS = 15000;

/** sash 方向键步进幅度（与独立终端窗口分隔条一致） */
const TERMINAL_SASH_KEY_STEP = 0.02;

/** 读取 yunaShell 桥（SSR/测试环境安全） */
function getShell() {
  return typeof window === 'undefined' ? undefined : window.yunaShell;
}

/** 上下文菜单锚点定位（视口内钳制，对应独立终端窗口右键菜单） */
function clampMenuPosition(x: number, y: number): { left: number; top: number } {
  const padding = 8;
  const estimatedWidth = 200;
  const estimatedHeight = 300;
  return {
    left: Math.max(
      padding,
      Math.min(x, window.innerWidth - estimatedWidth - padding),
    ),
    top: Math.max(
      padding,
      Math.min(y, window.innerHeight - estimatedHeight - padding),
    ),
  };
}

/** pane 树节点渲染（分支递归 + sash 分隔条；叶子由调用方渲染保持会话常驻挂载） */
function TerminalPaneNodeView({
  node,
  renderLeaf,
  onSashPointerDown,
  onSashEqualize,
  onSashStep,
}: {
  node: TerminalPaneNode;
  renderLeaf: (leaf: TerminalPaneLeaf) => ReactNode;
  onSashPointerDown: (
    branchId: string,
    index: number,
    orientation: TerminalSplitOrientation,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => void;
  onSashEqualize: (branchId: string, index: number) => void;
  onSashStep: (branchId: string, index: number, delta: number) => void;
}) {
  if (node.kind === 'leaf') {
    return <>{renderLeaf(node)}</>;
  }
  const horizontal = node.orientation === 'horizontal';
  return (
    <div className={`ref-editor-terminal-panes is-${node.orientation}`}>
      {node.children.map((child, index) => {
        const sashFraction =
          node.sizes.slice(0, index).reduce((sum, size) => sum + size, 0) +
          (node.sizes[index] ?? 0);
        return (
          <Fragment key={child.id}>
            {index > 0 ? (
              <div
                className="ref-editor-terminal-sash"
                role="separator"
                tabIndex={0}
                aria-orientation={horizontal ? 'vertical' : 'horizontal'}
                aria-valuenow={Math.round(sashFraction * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                onPointerDown={(event) =>
                  onSashPointerDown(node.id, index - 1, node.orientation, event)
                }
                onDoubleClick={() => onSashEqualize(node.id, index - 1)}
                onKeyDown={(event) => {
                  const decreaseKey = horizontal ? 'ArrowLeft' : 'ArrowUp';
                  const increaseKey = horizontal ? 'ArrowRight' : 'ArrowDown';
                  const delta =
                    event.key === decreaseKey
                      ? -TERMINAL_SASH_KEY_STEP
                      : event.key === increaseKey
                        ? TERMINAL_SASH_KEY_STEP
                        : 0;
                  if (delta === 0) {
                    return;
                  }
                  event.preventDefault();
                  onSashStep(node.id, index - 1, delta);
                }}
              />
            ) : null}
            <div
              className="ref-editor-terminal-branch-slot"
              style={{ flexGrow: node.sizes[index] ?? 1 }}
            >
              {child.kind === 'leaf' ? (
                renderLeaf(child)
              ) : (
                <TerminalPaneNodeView
                  node={child}
                  renderLeaf={renderLeaf}
                  onSashPointerDown={onSashPointerDown}
                  onSashEqualize={onSashEqualize}
                  onSashStep={onSashStep}
                />
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** 通用底部面板（tab 化：问题/输出/终端/调试；活动面板与最大化态持久化） */
export const EditorBottomPanel = memo(function EditorBottomPanel({
  t,
  heightPx,
  beginResize,
  sessions,
  activeSessionId,
  selectSession,
  closeSession,
  appendTerminal,
  onNewMiseTerminal,
  closePanel,
  onSessionExit,
  toggleMaximized,
  maximized,
  folders,
  workspace,
  onOpenProblem,
  onDetachSession,
}: EditorBottomPanelProps) {
  // 当前活动面板（切换即持久化）
  const [activeTab, setActiveTab] = useState<string>(readActivePanel);
  // 内置最大化态（宿主未接管时自管理 + 持久化）
  const [internalMaximized, setInternalMaximized] = useState<boolean>(readMaximized);
  // 新建终端下拉菜单开关状态
  const [terminalMenuOpen, setTerminalMenuOpen] = useState(false);
  // 「+」按钮外层包裹引用（菜单 portal 定位用）
  const terminalMenuWrapRef = useRef<HTMLDivElement | null>(null);
  // 当前查看线程 id（Debug 面板数据作用域）
  const threadId = useSyncExternalStore(subscribeAcpStream, getAcpVisibleThreadId, () => null);

  // ---- 终端 pane 树（n-pane 布局） ----
  // pane 树：叶子 = 会话组（一组会话共用 pane，activeIndex 指向展示会话），分支 = 方向节点
  const [paneTree, setPaneTree] = useState<TerminalPaneTree>(null);
  // 当前工作区键（与持久化键同口径规范化）：工作区切换时重置面板本地终端布局并重新读取持久化树
  const workspaceKey = editorTerminalPaneTreeStorageKey(workspace) ?? '';
  // 上一次生效的工作区键：仅真正切换工作区时终止收养会话，首次挂载不误杀
  const previousWorkspaceKeyRef = useRef(workspaceKey);
  // 工作区切换标记：本轮对账忽略尚未清空状态时残留的旧收养会话
  const workspaceSwitchedRef = useRef(false);
  // 持久化布局是否已在首轮对账时读取（防止挂载早期空会话覆盖存量布局）
  const treeInitRef = useRef(false);
  // 当前 pane 树已完成对账的目标工作区键（写入持久化前校验，防止旧树写入新工作区键）
  const hydratedWorkspaceKeyRef = useRef<string | null>(null);
  // 布局持久化防抖定时器
  const paneSaveTimerRef = useRef<number | null>(null);
  // 拆分意图：appendTerminal 异步创建会话后由对账 effect 落成新 pane（锚点 + 方向 + 时效）
  const pendingSplitRef = useRef<{
    orientation: TerminalSplitOrientation;
    anchorLeafId: string;
    expireAt: number;
  } | null>(null);
  // 面板本地收养的会话（外部拖入：不在宿主会话列表中的全局会话由面板托管渲染）
  const [adoptedSessions, setAdoptedSessions] = useState<EditorPtySession[]>([]);
  // 会话标题元数据（订阅全局会话表：rename 后标题即时刷新）
  const [sessionMeta, setSessionMeta] = useState<Record<string, { title?: string }>>({});
  // 已退出会话幽灵行（退出后保留行展示退出状态装饰，直到手动关闭）
  const [ghostSessions, setGhostSessions] = useState<
    Record<string, { title: string; exitCode: number | null }>
  >({});
  // 主动关闭抑制幽灵行（用户 kill 即移除，仅进程自然退出保留装饰行）
  const suppressGhostRef = useRef<Set<string>>(new Set());
  // 重启替换映射：oldId → 内部新 pty id（tab 身份保持 oldId；exit/关闭经由映射联动回收）
  const replacedSessionsRef = useRef<Map<string, string>>(new Map());
  // tab 行右键菜单（新建/重命名/拆分/收回/关闭）
  const [tabListMenu, setTabListMenu] = useState<{ sessionId: string; x: number; y: number } | null>(null);
  // 菜单落点：先按估算尺寸钳制，挂载后按实测尺寸二次修正（估算高度偏小时避免贴死视口底缘）
  const tabMenuRef = useRef<HTMLDivElement | null>(null);
  const [tabMenuPos, setTabMenuPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    setTabMenuPos(tabListMenu ? clampMenuPosition(tabListMenu.x, tabListMenu.y) : null);
  }, [tabListMenu]);
  useLayoutEffect(() => {
    const el = tabMenuRef.current;
    if (!el || !tabMenuPos || typeof window === 'undefined') {
      return;
    }
    const padding = 8;
    const rect = el.getBoundingClientRect();
    const left = Math.max(padding, Math.min(tabMenuPos.left, window.innerWidth - rect.width - padding));
    const top = Math.max(padding, Math.min(tabMenuPos.top, window.innerHeight - rect.height - padding));
    if (left !== tabMenuPos.left || top !== tabMenuPos.top) {
      setTabMenuPos({ left, top });
    }
  }, [tabMenuPos]);
  // 重命名弹窗目标 / 输入值 / 提交中
  const [renameTarget, setRenameTarget] = useState<{ sessionId: string; initial: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const renameInputRef = useRef<InputRef>(null);
  // 拖拽中的会话 id（dragend 判定「拖出为独立终端窗口」用）
  const dragSessionIdRef = useRef<string | null>(null);
  // 拖拽放置目标 pane（高亮 + 放置归属）
  const [dropTargetLeafId, setDropTargetLeafId] = useState<string | null>(null);
  // 终端内容区引用（dragend 判定拖出面板边界用）
  const terminalBodyRef = useRef<HTMLDivElement | null>(null);

  // LatestRef 镜像（异步回调内读取最新值，避免陈旧闭包）
  const paneTreeRef = useRef<TerminalPaneTree>(null);
  paneTreeRef.current = paneTree;
  /** 面板全部会话 = 宿主会话 + 本地收养会话（去重） */
  const allSessions = useMemo(() => {
    const known = new Set(sessions.map((session) => session.id));
    const extra = adoptedSessions.filter((session) => !known.has(session.id));
    return extra.length > 0 ? [...sessions, ...extra] : sessions;
  }, [sessions, adoptedSessions]);
  const allSessionsRef = useRef<EditorPtySession[]>(allSessions);
  allSessionsRef.current = allSessions;
  const adoptedSessionsRef = useRef<EditorPtySession[]>(adoptedSessions);
  adoptedSessionsRef.current = adoptedSessions;
  const sessionMetaRef = useRef(sessionMeta);
  sessionMetaRef.current = sessionMeta;

  // 宿主未传 maximized 时以内置态为准（组件卸载场景重读持久化）
  useEffect(() => {
    setInternalMaximized(readMaximized());
  }, []);

  // 实际生效的最大化态（宿主接管优先）
  const isMaximized = maximized ?? internalMaximized;

  // 活动 tab 变化：仅当前视图可见，其余上报不可见（扩展侧 viewsService 联动）
  useEffect(() => {
    const activeViewId = activeTab in PANEL_TAB_VIEW_IDS
      ? PANEL_TAB_VIEW_IDS[activeTab as PanelId]
      : undefined;
    for (const viewId of BOTTOM_PANEL_VIEW_IDS) {
      notifyIdeViewVisibility(viewId, viewId === activeViewId);
    }
  }, [activeTab]);

  // 面板卸载（关闭）：全部视图上报不可见
  useEffect(
    () => () => {
      for (const viewId of BOTTOM_PANEL_VIEW_IDS) {
        notifyIdeViewVisibility(viewId, false);
      }
    },
    [],
  );

  const pluginTabVersion = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  const pluginTabs = useMemo(() => {
    void pluginTabVersion;
    return pluginSlotRegistry.list('devtools.bottom.tab').flatMap((registration) => {
      const id = registration.entryId ?? registration.cellKey;
      if (!id) return [];
      return [{
        id: `plugin:${registration.pluginId}:${id}`,
        entryId: id,
        pluginId: registration.pluginId,
        title: resolvePluginSlotTitle(registration.meta)?.trim() || id,
      }];
    });
  }, [pluginTabVersion]);
  /** 底栏 tab 集（内置官方序：问题/输出/终端/调试；其后是插件 devtools tab） */
  const tabs = useMemo<BottomPanelTab[]>(
    () => [
      { id: 'problems', title: t('app.panelProblems') },
      { id: 'output', title: t('app.panelOutput') },
      { id: 'terminal', title: t('app.terminalTab') },
      { id: 'debug', title: t('app.debugPanelTab') },
      ...pluginTabs.map((tab) => ({ id: tab.id, title: tab.title })),
    ],
    [pluginTabs, t],
  );
  const activePluginTab = pluginTabs.find((tab) => tab.id === activeTab);

  /** 切换面板并持久化 */
  const selectTab = useCallback((id: string) => {
    setActiveTab(id);
    writeLocal(PANEL_ACTIVE_TAB_KEY, id);
  }, []);
  useEffect(() => {
    if (!(activeTab in PANEL_TAB_VIEW_IDS) && !pluginTabs.some((tab) => tab.id === activeTab)) {
      selectTab('terminal');
    }
  }, [activeTab, pluginTabs, selectTab]);
  // 视图聚焦请求（扩展 showChannel/openView）：切到对应面板 tab
  useEffect(
    () =>
      onIdeViewFocusRequested((viewId) => {
        consumePendingIdeViewFocus();
        const panelId = (Object.keys(PANEL_TAB_VIEW_IDS) as PanelId[]).find(
          (id) => PANEL_TAB_VIEW_IDS[id] === viewId,
        );
        if (panelId) {
          selectTab(panelId);
        }
      }),
    [selectTab],
  );

  // 面板挂载时补消费未处理的聚焦请求（请求早于挂载时不会丢失）
  useEffect(() => {
    const pendingViewId = consumePendingIdeViewFocus();
    if (!pendingViewId) {
      return;
    }
    const panelId = (Object.keys(PANEL_TAB_VIEW_IDS) as PanelId[]).find(
      (id) => PANEL_TAB_VIEW_IDS[id] === pendingViewId,
    );
    if (panelId) {
      selectTab(panelId);
    }
  }, [selectTab]);

  /** 双击分隔条：宿主接管优先，否则内置 toggle + 持久化 */
  const handleToggleMaximized = useCallback((): void => {
    if (toggleMaximized) {
      toggleMaximized();
      return;
    }
    setInternalMaximized((prev) => {
      const next = !prev;
      writeLocal(PANEL_MAXIMIZED_KEY, next);
      return next;
    });
  }, [toggleMaximized]);

  /** 选中终端会话（同时切回终端面板；树内活动会话同步） */
  const selectTerminalTab = useCallback(
    (id: string) => {
      selectTab('terminal');
      selectSession(id);
      setPaneTree((prev) => {
        const leaf = findPaneLeafBySession(prev, id);
        return leaf ? setActivePaneSession(prev, leaf.id, id) : prev;
      });
    },
    [selectTab, selectSession],
  );

  // ---- pane 树对账：恢复当前窗口/工作区的持久化布局 + 剪枝已死会话 + 未归属会话并入聚焦叶子 ----
  useEffect(() => {
    const previousWorkspaceKey = previousWorkspaceKeyRef.current;
    const switched = previousWorkspaceKey !== workspaceKey;
    previousWorkspaceKeyRef.current = workspaceKey;
    workspaceSwitchedRef.current = switched;
    // 工作区切换：终止面板收养的外部会话（属于当前窗口但不在宿主列表内），防止旧工作区 PTY 残留
    if (previousWorkspaceKey && switched && adoptedSessionsRef.current.length > 0) {
      const shell = getShell();
      if (shell) {
        for (const session of adoptedSessionsRef.current) {
          void shell.invoke('term:sessionKill', session.id).catch(() => undefined);
        }
      }
    }
    treeInitRef.current = false;
    hydratedWorkspaceKeyRef.current = null;
    // 工作区切换：同步取消旧工作区的待落盘布局，避免旧树写入新工作区键
    if (paneSaveTimerRef.current != null) {
      window.clearTimeout(paneSaveTimerRef.current);
      paneSaveTimerRef.current = null;
    }
    pendingSplitRef.current = null;
    replacedSessionsRef.current.clear();
    suppressGhostRef.current.clear();
    // 工作区切换：重置本地面板布局/收养会话状态，后续按新工作区重新读取
    setAdoptedSessions([]);
    setGhostSessions({});
    setDropTargetLeafId(null);
    setTabListMenu(null);
    setPaneTree(null);
    paneTreeRef.current = null;
  }, [workspaceKey]);

  useEffect(() => {
    // 工作区切换首轮对账：旧工作区会话（含收养会话）不得纳入新工作区布局
    const switched = workspaceSwitchedRef.current;
    workspaceSwitchedRef.current = false;
    const sessionsForReconcile = switched ? [] : allSessions;
    const liveIds = new Set(sessionsForReconcile.map((session) => session.id));
    let base = paneTreeRef.current;
    if (!treeInitRef.current) {
      treeInitRef.current = true;
      // 首轮读取当前窗口在当前工作区的持久化布局（会话已死的 pane 由对账剪枝跳过）
      base = loadEditorTerminalPaneTree(workspace);
    }
    let next: TerminalPaneTree;
    // 拆分意图消费：新建会话落地为独立 pane（新 pane 在源 pane 右/下侧）
    const pending = pendingSplitRef.current;
    if (pending) {
      const unassigned = sessionsForReconcile.filter(
        (session) => !findPaneLeafBySession(base, session.id),
      );
      if (Date.now() > pending.expireAt || unassigned.length > 1) {
        pendingSplitRef.current = null;
        next = reconcilePaneTree(base, liveIds, activeSessionId);
      } else if (unassigned.length === 1) {
        pendingSplitRef.current = null;
        next = reconcilePaneTree(
          insertPaneLeaf(base, pending.anchorLeafId, pending.orientation, [
            unassigned[0].id,
          ]),
          liveIds,
          activeSessionId,
        );
      } else {
        next = reconcilePaneTree(base, liveIds, activeSessionId);
      }
    } else {
      next = reconcilePaneTree(base, liveIds, activeSessionId);
    }
    paneTreeRef.current = next;
    hydratedWorkspaceKeyRef.current = workspaceKey;
    setPaneTree(next);
  }, [allSessions, activeSessionId, workspace, workspaceKey]);

  // ---- 布局持久化：当前窗口/工作区的 pane 树防抖落盘 ----
  useEffect(() => {
    if (!treeInitRef.current) {
      return undefined;
    }
    // 工作区未就绪时跳过布局持久化（不写全局键，防止跨工作区污染）
    if (!workspace) {
      return undefined;
    }
    // 对账尚未落到当前工作区时跳过持久化，防止旧工作区树写入新工作区键
    if (hydratedWorkspaceKeyRef.current !== workspaceKey) {
      return undefined;
    }
    if (paneSaveTimerRef.current != null) {
      window.clearTimeout(paneSaveTimerRef.current);
    }
    paneSaveTimerRef.current = window.setTimeout(() => {
      paneSaveTimerRef.current = null;
      // 落盘前再次校验目标工作区，防止延迟期间发生切换
      if (hydratedWorkspaceKeyRef.current !== workspaceKey) {
        return;
      }
      saveEditorTerminalPaneTree({ workspace, tree: paneTreeRef.current });
    }, TERMINAL_PANE_TREE_SAVE_DELAY_MS);
    return () => {
      if (paneSaveTimerRef.current != null) {
        window.clearTimeout(paneSaveTimerRef.current);
        paneSaveTimerRef.current = null;
      }
    };
  }, [paneTree, workspace, workspaceKey]);

  // ---- 全局会话表订阅：标题元数据跟随 rename 刷新（仅窗口会话，agent 会话不在 editor 面板展示） ----
  useEffect(() => {
    const shell = getShell();
    if (!shell?.invoke || !shell.subscribeTerminalSessionListChanged) {
      return undefined;
    }
    let cancelled = false;
    const refresh = () => {
      void shell
        .invoke('term:sessionList')
        .then((result) => {
          if (cancelled) {
            return;
          }
          const payload = result as
            | {
                ok?: boolean;
                sessions?: { id: string; title?: string; cwd?: string; origin?: string }[];
              }
            | null;
          if (!payload?.ok || !Array.isArray(payload.sessions)) {
            return;
          }
          const next: Record<string, { title?: string }> = {};
          for (const item of payload.sessions) {
            if (item?.id && item.origin !== 'agent') {
              next[item.id] = { title: item.title };
            }
          }
          setSessionMeta(next);
        }, () => undefined);
    };
    refresh();
    const unsubscribe = shell.subscribeTerminalSessionListChanged(refresh);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // tab 行右键菜单：点击外部 / Escape / 窗口失焦关闭
  useEffect(() => {
    if (!tabListMenu) {
      return undefined;
    }
    const onPointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.ref-editor-terminal-tab-menu')) {
        return;
      }
      setTabListMenu(null);
    };
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTabListMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [tabListMenu]);

  // 重命名弹窗打开后聚焦输入框并全选预填名称
  useEffect(() => {
    if (!renameTarget) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      renameInputRef.current?.focus({ cursor: 'all' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [renameTarget]);

  /** 空值或未变化直接关闭；请求期间确定按钮 loading，失败保留弹窗重试 */
  const confirmTabRename = useCallback(async () => {
    const target = renameTarget;
    const shell = getShell();
    if (!target || renameBusy || !shell) {
      return;
    }
    const next = renameValue.trim();
    if (!next || next === target.initial) {
      setRenameTarget(null);
      setRenameBusy(false);
      return;
    }
    setRenameBusy(true);
    try {
      await shell.invoke('term:sessionRename', target.sessionId, next);
      setRenameTarget(null);
    } finally {
      setRenameBusy(false);
    }
  }, [renameTarget, renameBusy, renameValue]);

  /** 关闭任意会话：收养会话由面板本地接管（kill + 移除），宿主会话走 closeSession；
      会话曾被重启替换时，其内部新 pty 一并回收（避免孤儿进程） */
  const closeAnySession = useCallback(
    (sessionId: string) => {
      const replacementId = replacedSessionsRef.current.get(sessionId);
      if (replacementId) {
        replacedSessionsRef.current.delete(sessionId);
        suppressGhostRef.current.add(replacementId);
        const shell = getShell();
        if (shell) {
          void shell.invoke('term:sessionKill', replacementId).catch(() => undefined);
        }
      }
      suppressGhostRef.current.add(sessionId);
      setGhostSessions((prev) => {
        if (!(sessionId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
      if (adoptedSessionsRef.current.some((session) => session.id === sessionId)) {
        const shell = getShell();
        if (shell) {
          void shell.invoke('term:sessionKill', sessionId).catch(() => undefined);
        }
        setAdoptedSessions((prev) => prev.filter((session) => session.id !== sessionId));
        return;
      }
      closeSession(sessionId);
    },
    [closeSession],
  );

  /**
   * 终端重启完成（视图绑定切换后回调，宿主侧收尾）：
   * tab 身份保持 oldId 不变（pane 树/宿主列表/视图 key 均不动，避免 key 重挂载丢失
   * xterm scrollback），仅回收旧 pty 并记录替换映射；后续旧会话 exit 与用户关闭都
   * 经由映射把内部新 pty 一并处理。
   */
  const handleSessionReplaced = useCallback(
    (oldSessionId: string, newSessionId: string) => {
      if (!oldSessionId || !newSessionId || oldSessionId === newSessionId) {
        return;
      }
      replacedSessionsRef.current.set(oldSessionId, newSessionId);
      suppressGhostRef.current.add(oldSessionId);
      const shell = getShell();
      if (shell) {
        void shell.invoke('term:sessionKill', oldSessionId).catch(() => undefined);
      }
    },
    [],
  );

  /** 会话退出：进程自然退出时保留幽灵行展示退出状态装饰（成功/失败）；主动关闭已抑制；
      重启替换的旧 pty 退出不改变 tab 身份（视图已内部重绑新 pty），不弹幽灵行、不移除宿主会话 */
  const handleSessionExit = useCallback(
    (sessionId: string) => {
      if (replacedSessionsRef.current.has(sessionId)) {
        replacedSessionsRef.current.delete(sessionId);
        suppressGhostRef.current.delete(sessionId);
        return;
      }
      if (suppressGhostRef.current.has(sessionId)) {
        suppressGhostRef.current.delete(sessionId);
      } else {
        const session = allSessionsRef.current.find((item) => item.id === sessionId);
        const title = sessionMetaRef.current[sessionId]?.title ?? session?.title ?? sessionId;
        setGhostSessions((prev) =>
          sessionId in prev ? prev : { ...prev, [sessionId]: { title, exitCode: null } },
        );
        // 退出码查询（BufferSlice.exitCode：0 成功 / 非 0 失败 / null 未知；会话死后仍可读）
        const shell = getShell();
        if (shell) {
          void shell.invoke('term:sessionBuffer', sessionId, 256).then(
            (result) => {
              const slice = result as { ok?: boolean; exitCode?: number | null } | null;
              if (!slice || slice.ok === false) {
                return;
              }
              setGhostSessions((prev) => {
                const ghost = prev[sessionId];
                if (!ghost) {
                  return prev;
                }
                return {
                  ...prev,
                  [sessionId]: {
                    ...ghost,
                    exitCode: typeof slice.exitCode === 'number' ? slice.exitCode : null,
                  },
                };
              });
            },
            () => undefined,
          );
        }
      }
      // 收养会话退出：面板本地移除（宿主会话由 onSessionExit 移除）
      if (adoptedSessionsRef.current.some((session) => session.id === sessionId)) {
        setAdoptedSessions((prev) => prev.filter((session) => session.id !== sessionId));
      }
      onSessionExit(sessionId);
    },
    [onSessionExit],
  );

  /** 收养外部会话：校验全局会话存在且非 agent 会话后由面板本地托管并挂入目标 pane */
  const adoptExternalSession = useCallback(
    (sessionId: string, targetLeafId: string | null) => {
      if (
        findPaneLeafBySession(paneTreeRef.current, sessionId) ||
        allSessionsRef.current.some((session) => session.id === sessionId)
      ) {
        return;
      }
      const shell = getShell();
      if (!shell) {
        return;
      }
      void shell
        .invoke('term:sessionInfo', sessionId)
        .then((result) => {
          const payload = result as
            | { ok?: boolean; session?: { id?: string; title?: string; origin?: string } | null }
            | null;
          if (!payload?.ok || !payload.session || payload.session.origin === 'agent') {
            return;
          }
          setAdoptedSessions((prev) =>
            prev.some((session) => session.id === sessionId)
              ? prev
              : [...prev, { id: sessionId, title: payload.session?.title ?? '' }],
          );
          if (targetLeafId) {
            setPaneTree((prev) => appendSessionToPaneLeaf(prev, targetLeafId, sessionId));
          }
        }, () => undefined);
    },
    [],
  );

  /** 请求拆分：记下锚点 pane 与方向，新建会话落地后由对账 effect 插入新 pane */
  const requestSplitPane = useCallback(
    (sessionId: string, orientation: TerminalSplitOrientation) => {
      const leaf = findPaneLeafBySession(paneTreeRef.current, sessionId);
      setTabListMenu(null);
      if (!leaf) {
        return;
      }
      pendingSplitRef.current = {
        orientation,
        anchorLeafId: leaf.id,
        expireAt: Date.now() + TERMINAL_SPLIT_CREATE_TTL_MS,
      };
      appendTerminal();
    },
    [appendTerminal],
  );

  /** 收回单栏：全部会话并入聚焦 pane，进程保留 */
  const unsplitToSinglePane = useCallback(() => {
    setTabListMenu(null);
    setPaneTree((prev) => {
      const leaves = getPaneLeaves(prev);
      if (leaves.length <= 1) {
        return prev;
      }
      const focused =
        (activeSessionId ? findPaneLeafBySession(prev, activeSessionId) : null) ?? leaves[0];
      return mergeTreeToSinglePane(prev, focused.id);
    });
  }, [activeSessionId]);

  /** 关闭 pane：逐个关闭其会话（进程终止），叶子随对账折叠 */
  const closePaneLeaf = useCallback(
    (leafId: string) => {
      setTabListMenu(null);
      const leaf = findPaneLeafById(paneTreeRef.current, leafId);
      if (!leaf) {
        return;
      }
      for (const sessionId of leaf.sessions) {
        closeAnySession(sessionId);
      }
    },
    [closeAnySession],
  );

  /** 拖出为独立终端窗口：打开独立窗口（全局会话表展示该会话）+ 移除面板归属 */
  const detachSessionToWindow = useCallback(
    (sessionId: string) => {
      const shell = getShell();
      if (shell) {
        void shell.invoke('terminalWindow:open').then(() => undefined, () => undefined);
      }
      if (adoptedSessionsRef.current.some((session) => session.id === sessionId)) {
        setAdoptedSessions((prev) => prev.filter((session) => session.id !== sessionId));
        return;
      }
      onDetachSession?.(sessionId);
    },
    [onDetachSession],
  );

  /** tab 行放置：同 pane 重排 / 跨 pane 移动（拖到另一组 = 移动）；外部会话走收养 */
  const handleDropOnRow = useCallback(
    (sourceId: string, targetId: string) => {
      if (sourceId === targetId) {
        return;
      }
      setPaneTree((prev) => {
        const sourceLeaf = findPaneLeafBySession(prev, sourceId);
        const targetLeaf = findPaneLeafBySession(prev, targetId);
        if (!targetLeaf) {
          return prev;
        }
        if (sourceLeaf && sourceLeaf.id === targetLeaf.id) {
          return reorderSessionInPane(prev, sourceId, targetId);
        }
        if (sourceLeaf) {
          return moveSessionToPane(prev, sourceId, targetLeaf.id, targetId);
        }
        return prev;
      });
      if (!findPaneLeafBySession(paneTreeRef.current, sourceId)) {
        const targetLeaf = findPaneLeafBySession(paneTreeRef.current, targetId);
        void adoptExternalSession(sourceId, targetLeaf?.id ?? null);
      }
    },
    [adoptExternalSession],
  );

  /** sash 指针拖拽：沿分支轴按指针位置定位相邻两侧比例 */
  const handleSashPointerDown = useCallback(
    (
      branchId: string,
      index: number,
      orientation: TerminalSplitOrientation,
      event: ReactPointerEvent<HTMLDivElement>,
    ) => {
      const branchEl = event.currentTarget.parentElement;
      if (!branchEl) {
        return;
      }
      event.preventDefault();
      const rect = branchEl.getBoundingClientRect();
      const update = (clientX: number, clientY: number) => {
        const fraction =
          orientation === 'horizontal'
            ? (clientX - rect.left) / rect.width
            : (clientY - rect.top) / rect.height;
        setPaneTree((prev) => setPaneSashRatio(prev, branchId, index, fraction));
      };
      const onPointerMove = (moveEvent: PointerEvent) =>
        update(moveEvent.clientX, moveEvent.clientY);
      const onPointerUp = () => {
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', onPointerUp);
      };
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', onPointerUp);
    },
    [],
  );

  /** sash 双击：等分相邻两块 */
  const handleSashEqualize = useCallback((branchId: string, index: number) => {
    setPaneTree((prev) => equalizePaneSash(prev, branchId, index));
  }, []);

  /** sash 方向键步进（2% 步进，钳制两侧最小占比） */
  const handleSashStep = useCallback((branchId: string, index: number, delta: number) => {
    setPaneTree((prev) => stepPaneSashRatio(prev, branchId, index, delta));
  }, []);

  /** 终端内右键菜单「重命名」：弹宿主重命名弹窗 */
  const handleMenuSessionRename = useCallback(
    (sessionId: string) => {
      const session = allSessionsRef.current.find((item) => item.id === sessionId);
      const initial = sessionMetaRef.current[sessionId]?.title ?? session?.title ?? sessionId;
      setRenameValue(initial);
      setRenameTarget({ sessionId, initial });
    },
    [],
  );

  /** 终端内右键菜单「拆分终端」：默认向右拆分（新 pane 在源 pane 右侧） */
  const handleMenuSessionSplit = useCallback(
    (sessionId: string) => {
      requestSplitPane(sessionId, 'horizontal');
    },
    [requestSplitPane],
  );

  /** 终端本地文件链接打开（本地链接 = 在编辑器打开并定位行列）：
      绝对路径 → 工作区 folder（最长前缀匹配）→ rel；不在工作区的路径回落内置浏览器打开 */
  const handleTerminalOpenPath = useCallback(
    (target: { path: string; line?: number; col?: number }) => {
      const normalized = target.path.replace(/\\/g, '/');
      const roots: { rootKey: string; root: string }[] = (folders ?? []).map((folder) => ({
        rootKey: folder.rootKey,
        root: folder.absPath.replace(/\\/g, '/').replace(/\/+$/, ''),
      }));
      if (workspace) {
        const workspaceRoot = workspace.replace(/\\/g, '/').replace(/\/+$/, '');
        if (!roots.some((item) => item.root.toLowerCase() === workspaceRoot.toLowerCase())) {
          roots.push({ rootKey: 'main', root: workspaceRoot });
        }
      }
      // 最长前缀匹配：多根工作区按最深根解析（按归属 folder 打开的语义）
      let matched: { rootKey: string; rel: string; rootLength: number } | null = null;
      const lowerPath = normalized.toLowerCase();
      for (const { rootKey, root } of roots) {
        const lowerRoot = root.toLowerCase();
        const rel =
          lowerPath === lowerRoot
            ? ''
            : lowerPath.startsWith(`${lowerRoot}/`)
              ? normalized.slice(root.length + 1)
              : null;
        if (rel !== null && (!matched || root.length > matched.rootLength)) {
          matched = { rootKey, rel, rootLength: root.length };
        }
      }
      // 命中工作区 → 编辑器打开并定位行（col 由编辑器侧能力决定，当前开放到行）
      if (matched && matched.rel && onOpenProblem) {
        onOpenProblem(matched.rel, matched.rootKey, target.line ?? 1);
        return;
      }
      // 未命中工作区：回落内置浏览器（file:// URI；与引擎未接线回落一致）
      void openTerminalLinkInBuiltinBrowser(`file:///${normalized.replace(/^\/+/, '')}`);
    },
    [folders, workspace, onOpenProblem],
  );

  /** Problems 面板可见（folders 数据可用时才挂载，避免空数据面板） */
  const problemsReady = Boolean(folders);

  // ---- 终端区域派生数据 ----
  const leaves = useMemo(() => getPaneLeaves(paneTree), [paneTree]);
  const sessionById = useMemo(() => {
    const map = new Map<string, EditorPtySession>();
    for (const session of allSessions) {
      map.set(session.id, session);
    }
    return map;
  }, [allSessions]);
  const ghostEntries = useMemo(() => Object.entries(ghostSessions), [ghostSessions]);

  /** 行标题：全局会话表元数据优先（rename 后即时生效），回落宿主标题 */
  const displayTitle = useCallback(
    (session: EditorPtySession): string => sessionMeta[session.id]?.title || session.title,
    [sessionMeta],
  );

  /** 叶子渲染：会话常驻挂载（切 tab 不销毁 PTY），仅活动会话可见 */
  const renderTerminalLeaf = (leaf: TerminalPaneLeaf): ReactNode => {
    const leafActiveId = leaf.sessions[leaf.activeIndex] ?? null;
    const isFocusedLeaf = leafActiveId != null && leafActiveId === activeSessionId;
    return (
      <div
        className={`ref-editor-terminal-split-pane ${isFocusedLeaf ? 'is-focused' : ''} ${
          dropTargetLeafId === leaf.id ? 'is-drop-target' : ''
        }`}
        data-pane-id={leaf.id}
        onMouseDown={() => {
          if (leafActiveId && leafActiveId !== activeSessionId) {
            selectTerminalTab(leafActiveId);
          }
        }}
        onDragOver={(event: ReactDragEvent<HTMLDivElement>) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setDropTargetLeafId(leaf.id);
        }}
        onDragLeave={() => {
          setDropTargetLeafId((current) => (current === leaf.id ? null : current));
        }}
        onDrop={(event: ReactDragEvent<HTMLDivElement>) => {
          event.preventDefault();
          setDropTargetLeafId((current) => (current === leaf.id ? null : current));
          const sourceId = event.dataTransfer.getData(TERMINAL_SESSION_DND_MIME);
          if (!sourceId) {
            return;
          }
          if (findPaneLeafBySession(paneTreeRef.current, sourceId)) {
            setPaneTree((prev) => moveSessionToPane(prev, sourceId, leaf.id));
          } else {
            // 外部会话拖入 pane：校验后收养并挂入该 pane（支持从独立窗口拖回）
            void adoptExternalSession(sourceId, leaf.id);
          }
        }}
      >
        {leaves.length > 1 ? (
          <div className="ref-editor-terminal-split-pane-controls">
            <button
              type="button"
              className="ref-editor-terminal-split-pane-control"
              onClick={unsplitToSinglePane}
            >
              {t('app.universalTerminalPane.unsplit')}
            </button>
            <button
              type="button"
              className="ref-editor-terminal-split-pane-control"
              onClick={() => closePaneLeaf(leaf.id)}
            >
              {t('app.universalTerminalPane.close')}
            </button>
          </div>
        ) : null}
        {leaf.sessions.map((sessionId) => {
          const session = sessionById.get(sessionId);
          if (!session) {
            return null;
          }
          return (
            <div
              key={sessionId}
              className={`ref-editor-terminal-pane-session ${
                sessionId === leafActiveId ? 'is-visible' : ''
              }`}
            >
              <PtyTerminalView
                sessionId={sessionId}
                active={activeTab === 'terminal' && isFocusedLeaf && sessionId === leafActiveId}
                compactChrome
                onSessionExit={() => handleSessionExit(sessionId)}
                onSessionRename={handleMenuSessionRename}
                onSessionKill={closeAnySession}
                onSessionSplit={handleMenuSessionSplit}
                onSessionReplaced={handleSessionReplaced}
                onTerminalOpenPath={handleTerminalOpenPath}
              />
            </div>
          );
        })}
      </div>
    );
  };

  /** tab 行渲染（状态图标 + 标题 + 关闭按钮 + 活动指示） */
  const renderSessionRow = (session: EditorPtySession): ReactNode => {
    const title = displayTitle(session);
    const isActiveRow = session.id === activeSessionId;
    return (
      <div
        key={session.id}
        className={`ref-editor-terminal-tablist-row ${isActiveRow ? 'is-active' : ''}`}
        role="presentation"
        draggable
        onDragStart={(event: ReactDragEvent<HTMLDivElement>) => {
          event.dataTransfer.setData(TERMINAL_SESSION_DND_MIME, session.id);
          event.dataTransfer.effectAllowed = 'move';
          dragSessionIdRef.current = session.id;
        }}
        onDragEnd={(event: ReactDragEvent<HTMLDivElement>) => {
          const draggedId = dragSessionIdRef.current;
          dragSessionIdRef.current = null;
          if (!draggedId) {
            return;
          }
          // 落点在终端内容区之外 → 拖出为独立终端窗口（分离语义）
          const rect = terminalBodyRef.current?.getBoundingClientRect();
          if (
            !rect ||
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          ) {
            detachSessionToWindow(draggedId);
          }
        }}
        onDragOver={(event: ReactDragEvent<HTMLDivElement>) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(event: ReactDragEvent<HTMLDivElement>) => {
          event.preventDefault();
          const sourceId = event.dataTransfer.getData(TERMINAL_SESSION_DND_MIME);
          if (sourceId) {
            handleDropOnRow(sourceId, session.id);
          }
        }}
        onContextMenu={(event: ReactMouseEvent<HTMLDivElement>) => {
          event.preventDefault();
          setTabListMenu({ sessionId: session.id, x: event.clientX, y: event.clientY });
        }}
      >
        <span className="ref-editor-terminal-row-status is-running" aria-hidden />
        <button
          type="button"
          role="tab"
          aria-selected={isActiveRow}
          className="ref-editor-terminal-row-main"
          title={title}
          onClick={() => selectTerminalTab(session.id)}
        >
          {title}
        </button>
        <button
          type="button"
          className="ref-editor-terminal-row-close"
          aria-label={t('app.closeTerminalTab')}
          onClick={(event) => {
            event.stopPropagation();
            closeAnySession(session.id);
          }}
        >
          <IconCloseSmall />
        </button>
      </div>
    );
  };

  return (
    <>
      {/* 高度调整分隔条（双击切换最大化，官方 toggleMaximizedPanel 语义） */}
      <div
        className="ref-editor-terminal-resize-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('app.resizeEditorTerminalAria')}
        title={t('app.resizeEditorTerminalTitle')}
        onMouseDown={beginResize}
        onDoubleClick={handleToggleMaximized}
      />
      <div
        className={`ref-editor-split-bottom ${isMaximized ? 'is-maximized' : ''}`}
        data-testid="editor-bottom-panel"
        style={
          isMaximized
            ? undefined
            : {
                flex: `0 0 ${heightPx}px`,
                minHeight: EDITOR_TERMINAL_H_MIN,
                maxHeight: `${Math.floor(window.innerHeight * EDITOR_TERMINAL_H_MAX_RATIO)}px`,
              }
        }
      >
        <div className="ref-editor-panel-terminal-tabs">
          <div className="ref-editor-terminal-tabs-scroll" role="tablist" aria-label={t('app.terminalTab')}>
            {/* 面板 tab（Problems/Output/终端/调试；终端会话 tab 迁入终端内容区左侧列表） */}
            {tabs.map((tab) => (
              <div key={tab.id} className={`ref-editor-terminal-tab ${activeTab === tab.id ? 'is-active' : ''}`} role="presentation">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  className="ref-editor-terminal-tab-main"
                  onClick={() => selectTab(tab.id)}
                >
                  {tab.title}
                </button>
              </div>
            ))}
          </div>
          <span className="ref-editor-panel-tab-spacer" aria-hidden />
          {/* 新建终端下拉菜单（仅终端面板激活时展示，保持原入口） */}
          {activeTab === 'terminal' ? (
            <div className="ref-menu-dropdown-wrap" ref={terminalMenuWrapRef}>
              <button
                type="button"
                className={`ref-editor-terminal-icon-btn ${terminalMenuOpen ? 'is-active' : ''}`}
                title={t('app.newTerminalTitle')}
                aria-label={t('app.menuNewTerminal')}
                aria-haspopup="menu"
                aria-expanded={terminalMenuOpen}
                onClick={() => setTerminalMenuOpen((prev) => !prev)}
              >
                <IconPlus />
              </button>
              {terminalMenuOpen ? (
                <NewTerminalMenu
                  anchorEl={terminalMenuWrapRef.current}
                  onClose={() => setTerminalMenuOpen(false)}
                  onNewTerminal={appendTerminal}
                  onNewMiseTerminal={onNewMiseTerminal}
                />
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            className="ref-editor-terminal-icon-btn"
            title={t('app.closeTerminalPanel')}
            aria-label={t('app.closeTerminalPanel')}
            onClick={closePanel}
          >
            <IconCloseSmall />
          </button>
        </div>
        <div className="ref-editor-terminal-stack">
          {/* Problems 面板（markers 同口径；folders 可用才挂载） */}
          {activeTab === 'problems' && problemsReady && onOpenProblem ? (
            <div className="ref-editor-terminal-pane is-active">
              <ProblemsPanel folders={folders ?? []} workspace={workspace ?? null} t={t} onOpenProblem={onOpenProblem} />
            </div>
          ) : null}
          {/* Output 面板（通道下拉 + 内容） */}
          {activeTab === 'output' ? (
            <div className="ref-editor-terminal-pane is-active">
              <OutputPanel t={t} />
            </div>
          ) : null}
          {/* 终端内容区（左 tab 列表 + 右 pane 树；非终端 tab 时整块隐藏，会话保持常驻挂载） */}
          <div
            ref={terminalBodyRef}
            className={`ref-editor-terminal-body ${activeTab === 'terminal' ? '' : 'is-hidden'}`}
          >
            <div
              className="ref-editor-terminal-tablist"
              role="tablist"
              aria-label={t('app.terminalTab')}
              onDragOver={(event: ReactDragEvent<HTMLDivElement>) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event: ReactDragEvent<HTMLDivElement>) => {
                event.preventDefault();
                const sourceId = event.dataTransfer.getData(TERMINAL_SESSION_DND_MIME);
                if (!sourceId) {
                  return;
                }
                // 落在列表空白处：树内会话移动到聚焦 pane；外部会话收养到聚焦 pane
                const focusedLeaf =
                  (activeSessionId ? findPaneLeafBySession(paneTreeRef.current, activeSessionId) : null) ??
                  getPaneLeaves(paneTreeRef.current)[0] ??
                  null;
                if (findPaneLeafBySession(paneTreeRef.current, sourceId)) {
                  if (focusedLeaf) {
                    setPaneTree((prev) => moveSessionToPane(prev, sourceId, focusedLeaf.id));
                  }
                } else {
                  void adoptExternalSession(sourceId, focusedLeaf?.id ?? null);
                }
              }}
            >
              {leaves.map((leaf, leafIndex) => (
                <Fragment key={leaf.id}>
                  {leafIndex > 0 ? <div className="ref-editor-terminal-tablist-sep" role="presentation" /> : null}
                  {leaf.sessions.map((sessionId) => {
                    const session = sessionById.get(sessionId);
                    return session ? renderSessionRow(session) : null;
                  })}
                </Fragment>
              ))}
              {/* 已退出会话幽灵行（退出状态装饰直到手动关闭） */}
              {ghostEntries.length > 0 ? (
                <div className="ref-editor-terminal-tablist-sep" role="presentation" />
              ) : null}
              {ghostEntries.map(([sessionId, ghost]) => (
                <div key={sessionId} className="ref-editor-terminal-tablist-row is-ghost" role="presentation">
                  <span
                    className={`ref-editor-terminal-row-status ${
                      ghost.exitCode === 0
                        ? 'is-exit-success'
                        : ghost.exitCode != null
                          ? 'is-exit-failure'
                          : 'is-exited'
                    }`}
                    aria-hidden
                  />
                  <span
                    className="ref-editor-terminal-row-main"
                    title={t('app.universalTerminalSessionExited', {
                      code: ghost.exitCode === null ? '?' : String(ghost.exitCode),
                    })}
                  >
                    {ghost.title}
                  </span>
                  <button
                    type="button"
                    className="ref-editor-terminal-row-close"
                    aria-label={t('app.closeTerminalTab')}
                    onClick={() =>
                      setGhostSessions((prev) => {
                        if (!(sessionId in prev)) {
                          return prev;
                        }
                        const next = { ...prev };
                        delete next[sessionId];
                        return next;
                      })
                    }
                  >
                    <IconCloseSmall />
                  </button>
                </div>
              ))}
            </div>
            {/* pane 树（n-pane 拆分；空会话时无内容） */}
            <div className="ref-editor-terminal-panearea">
              {paneTree ? (
                <TerminalPaneNodeView
                  node={paneTree}
                  renderLeaf={renderTerminalLeaf}
                  onSashPointerDown={handleSashPointerDown}
                  onSashEqualize={handleSashEqualize}
                  onSashStep={handleSashStep}
                />
              ) : null}
            </div>
          </div>
          {/* Debug 内容（仅激活时挂载） */}
          {activePluginTab ? (
            <div className="ref-editor-terminal-pane is-active">
              <PluginSlotOutlet
                slotId="devtools.bottom.tab"
                context={{
                  threadId: null,
                  workspaceRoot: workspace ?? null,
                  activeWorkflowId: null,
                  t,
                }}
                pluginId={activePluginTab.pluginId}
                entryKey={activePluginTab.entryId}
                only={activePluginTab.entryId}
              />
            </div>
          ) : null}          {activeTab === 'debug' ? (
            <div className="ref-editor-terminal-pane is-active">
              <DebugDockPanel threadId={threadId ?? ''} />
            </div>
          ) : null}
        </div>
      </div>
      {/* 终端 tab 上下文菜单（右键项：新建/重命名/拆分/收回/关闭） */}
      {tabListMenu && tabMenuPos ? (
        <div
          ref={tabMenuRef}
          className="ref-uterm-dropdown ref-uterm-context-menu ref-editor-terminal-tab-menu"
          role="menu"
          aria-label={t('app.universalTerminalTabHeader.contextMenuLabel')}
          style={{ left: tabMenuPos.left, top: tabMenuPos.top, right: 'auto' }}
        >
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              setTabListMenu(null);
              appendTerminal();
            }}
          >
            {t('app.universalTerminalTabHeader.newTerminal')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const target = tabListMenu.sessionId;
              const session = sessionById.get(target);
              setTabListMenu(null);
              if (session) {
                setRenameValue(displayTitle(session));
                setRenameTarget({ sessionId: target, initial: displayTitle(session) });
              }
            }}
          >
            {t('app.universalTerminalTabHeader.renameTerminal')}
          </button>
          <div className="ref-uterm-dropdown-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => requestSplitPane(tabListMenu.sessionId, 'horizontal')}
          >
            {t('app.universalTerminalTabHeader.splitRight')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => requestSplitPane(tabListMenu.sessionId, 'vertical')}
          >
            {t('app.universalTerminalTabHeader.splitDown')}
          </button>
          <div className="ref-uterm-dropdown-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            disabled={leaves.length <= 1}
            onClick={unsplitToSinglePane}
          >
            {t('app.universalTerminalPane.unsplit')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const leaf = findPaneLeafBySession(paneTreeRef.current, tabListMenu.sessionId);
              if (leaf) {
                closePaneLeaf(leaf.id);
              } else {
                setTabListMenu(null);
              }
            }}
          >
            {t('app.universalTerminalPane.close')}
          </button>
          <div className="ref-uterm-dropdown-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const target = tabListMenu.sessionId;
              setTabListMenu(null);
              closeAnySession(target);
            }}
          >
            {t('app.closeTerminalTab')}
          </button>
        </div>
      ) : null}
      {/* 会话重命名弹窗（term:sessionRename；getContainer=false 内联当前面板树） */}
      <Modal
        open={renameTarget != null}
        title={t('app.universalTerminalTabHeader.renameTerminal')}
        okText={t('common.rename')}
        cancelText={t('common.cancel')}
        confirmLoading={renameBusy}
        getContainer={false}
        zIndex={12000}
        destroyOnHidden
        onOk={() => void confirmTabRename()}
        onCancel={() => setRenameTarget(null)}
      >
        <Input
          ref={renameInputRef}
          value={renameValue}
          placeholder={t('app.universalTerminalTabHeader.renamePrompt')}
          onChange={(event) => setRenameValue(event.target.value)}
          onPressEnter={() => void confirmTabRename()}
        />
      </Modal>
    </>
  );
});
