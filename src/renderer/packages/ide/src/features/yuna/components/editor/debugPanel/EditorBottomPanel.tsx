/**
 * EditorBottomPanel — 通用底部面板（PanelHost 范式）。
 *
 * 官方语义（panelPart.ts）：面板 tab 化（Problems/Output/终端/调试）+ 活动面板持久化；
 * terminal/debug 作为内置面板迁入，会话常驻挂载（切 tab 不销毁 PTY）。
 * 新增 props 均为可选：既有调用点（EditorMainPanel）零改动可编译，缺省行为不回归。
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEventHandler } from 'react';
import { PtyTerminalView } from '../PtyTerminalView';
import { NewTerminalMenu } from '../../menus/NewTerminalMenu';
import { IconCloseSmall, IconPlus } from '../../common/icons';
import { DebugDockPanel } from '../../debugDock/DebugDockPanel';
import { ProblemsPanel } from '../panels/ProblemsPanel';
import { OutputPanel } from '../panels/OutputPanel';
import { getAcpVisibleThreadId, subscribeAcpStream } from '../../../utils/acpStreamStore';
import {
  IDE_VIEW_ID_DEBUG,
  IDE_VIEW_ID_OUTPUT,
  IDE_VIEW_ID_PROBLEMS,
  IDE_VIEW_ID_TERMINAL,
  consumePendingIdeViewFocus,
  notifyIdeViewVisibility,
  onIdeViewFocusRequested,
} from '../../../utils/ideViewHostBridge';
import { readLocal, writeLocal } from '../../../utils/localStore';
import { PANEL_ACTIVE_TAB_KEY, PANEL_MAXIMIZED_KEY, type PanelId } from '../panels/panelRegistry';
import type { TFunction } from '../../../i18n';
import type { EditorPtySession } from '../../../hooks/useEditorTabs';
import type { YunaFolder } from '../../../utils/workspaceFolders';
import { EDITOR_TERMINAL_H_MAX_RATIO, EDITOR_TERMINAL_H_MIN } from '../../../hooks/useEditorTabs';

/** 底栏面板 tab 模型（官方面板 id 语义） */
interface BottomPanelTab {
  /** 面板 id */
  id: PanelId;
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
function readActivePanel(): PanelId {
  const raw = readLocal(PANEL_ACTIVE_TAB_KEY);
  return raw === 'debug' || raw === 'problems' || raw === 'output' ? raw : 'terminal';
}

/** 读取持久化的最大化态 */
function readMaximized(): boolean {
  return readLocal<boolean>(PANEL_MAXIMIZED_KEY, false) === true;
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
}: EditorBottomPanelProps) {
  // 当前活动面板（切换即持久化）
  const [activeTab, setActiveTab] = useState<PanelId>(readActivePanel);
  // 内置最大化态（宿主未接管时自管理 + 持久化）
  const [internalMaximized, setInternalMaximized] = useState<boolean>(readMaximized);
  // 新建终端下拉菜单开关状态
  const [terminalMenuOpen, setTerminalMenuOpen] = useState(false);
  // 「+」按钮外层包裹引用（菜单 portal 定位用）
  const terminalMenuWrapRef = useRef<HTMLDivElement | null>(null);
  // 当前查看线程 id（Debug 面板数据作用域）
  const threadId = useSyncExternalStore(subscribeAcpStream, getAcpVisibleThreadId, () => null);

  // 宿主未传 maximized 时以内置态为准（组件卸载场景重读持久化）
  useEffect(() => {
    setInternalMaximized(readMaximized());
  }, []);

  // 实际生效的最大化态（宿主接管优先）
  const isMaximized = maximized ?? internalMaximized;

  // 活动 tab 变化：仅当前视图可见，其余上报不可见（扩展侧 viewsService 联动）
  useEffect(() => {
    const activeViewId = PANEL_TAB_VIEW_IDS[activeTab];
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

  /** 底栏 tab 集（官方序：问题/输出/终端/调试） */
  const tabs = useMemo<BottomPanelTab[]>(
    () => [
      { id: 'problems', title: t('app.panelProblems') },
      { id: 'output', title: t('app.panelOutput') },
      { id: 'terminal', title: t('app.terminalTab') },
      { id: 'debug', title: t('app.debugPanelTab') },
    ],
    [t],
  );

  /** 切换面板并持久化 */
  const selectTab = useCallback((id: PanelId) => {
    setActiveTab(id);
    writeLocal(PANEL_ACTIVE_TAB_KEY, id);
  }, []);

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

  /** 选中终端会话（同时切回终端面板） */
  const selectTerminalTab = useCallback(
    (id: string) => {
      selectTab('terminal');
      selectSession(id);
    },
    [selectTab, selectSession],
  );

  /** Problems 面板可见（folders 数据可用时才挂载，避免空数据面板） */
  const problemsReady = Boolean(folders);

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
            {/* 面板 tab（Problems/Output/终端/调试） */}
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
            {/* 终端会话 tab（终端面板内会话切换，保留原交互） */}
            {sessions.map((session) => {
              const isActive = activeTab === 'terminal' && session.id === activeSessionId;
              return (
                <div key={session.id} className={`ref-editor-terminal-tab ${isActive ? 'is-active' : ''}`} role="presentation">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className="ref-editor-terminal-tab-main"
                    onClick={() => selectTerminalTab(session.id)}
                  >
                    {session.title}
                  </button>
                  <button
                    type="button"
                    className="ref-editor-terminal-tab-close"
                    aria-label={t('app.closeTerminalTab')}
                    onClick={(event) => {
                      event.stopPropagation();
                      closeSession(session.id);
                    }}
                  >
                    <IconCloseSmall />
                  </button>
                </div>
              );
            })}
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
          {/* Problems 面板（markers 同源；folders 可用才挂载） */}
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
          {/* 终端会话常驻挂载（切面板不销毁 PTY） */}
          {sessions.map((session) => (
            <div
              key={session.id}
              className={`ref-editor-terminal-pane ${
                activeTab === 'terminal' && session.id === activeSessionId ? 'is-active' : ''
              }`}
            >
              <PtyTerminalView
                sessionId={session.id}
                active={activeTab === 'terminal' && session.id === activeSessionId}
                compactChrome
                onSessionExit={() => onSessionExit(session.id)}
              />
            </div>
          ))}
          {/* Debug 内容（仅激活时挂载） */}
          {activeTab === 'debug' ? (
            <div className="ref-editor-terminal-pane is-active">
              <DebugDockPanel threadId={threadId ?? ''} />
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
});
