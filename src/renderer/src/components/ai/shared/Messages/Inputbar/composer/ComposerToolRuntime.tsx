// info Composer 工具运行时宿主组件
// info 提供工具运行时 Provider、Token 调和、启动器控制器等核心能力

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import styled from 'styled-components';

import {
  ComposerToolProvider,
  ComposerToolDerivedStateProvider,
  useComposerToolProviderState,
  useComposerToolProviderDispatch,
  useComposerToolProviderLaunchers,
} from './toolRuntime/ComposerToolRuntimeProvider';
import type {
  ComposerToolState,
  ComposerToolDispatch,
} from './toolRuntime/ComposerToolRuntimeProvider';

import { getAllTools, getToolsForScope } from './toolRuntime/builtinTools';
import type {
  ComposerToolScope,
  ComposerToolTranslate,
  ToolActionKey,
  ToolActionMap,
  ToolContext,
  ToolDefinition,
  ToolRenderContext,
  ToolStateKey,
  ToolStateMap,
} from './toolRuntime/types';
import type {
  ComposerToolLauncher,
  ComposerToolLauncherActionOptions,
} from './toolLauncher';
import type { ComposerSerializedToken } from './types';
import { useQuickPanel } from './quickPanel/useQuickPanel';
import { useOptionalQuickPanel } from './quickPanel/useQuickPanel';
import type { QuickPanelInputAdapter } from './quickPanel/types';
import type { QuickPanelListItem } from './quickPanel/types';

// info 统一面板控制接口（简化版）
interface ComposerUnifiedPanelControl {
  // info 面板是否可用
  available: boolean;
  // info 打开面板
  open: () => void;
}

// info 运行时动作接口
interface ComposerToolRuntimeActions {
  // info 添加新话题
  addNewTopic: () => void;
  // info 文本变更
  onTextChange: (updater: string | ((prev: string) => string)) => void;
}

// info 运行时 Provider Props
interface ComposerToolRuntimeProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info 初始状态
  initialState?: Partial<ComposerToolState>;
  // info 外部动作
  actions: ComposerToolRuntimeActions;
}

// info Composer 工具运行时 Provider 包装器
export const ComposerToolRuntimeProvider: React.FC<
  ComposerToolRuntimeProviderProps
> = ({ children, initialState, actions }) => {
  return (
    <ComposerToolProvider initialState={initialState} actions={actions}>
      {children}
    </ComposerToolProvider>
  );
};

// info 运行时 Bootstrap Props
interface ComposerToolRuntimeBootstrapProps {
  // info 工具作用域
  scope: ComposerToolScope;
  // info 模型
  model?: { id: string; providerId: string; name: string };
  // info 会话信息
  session?: ToolContext['session'];
}

// info 通用工具定义类型
type AnyToolDefinition = ToolDefinition<
  readonly ToolStateKey[],
  readonly ToolActionKey[]
>;

// info 恒等翻译函数（项目未集成 i18n 框架，key 即最终文案）
const IDENTITY_TRANSLATE: ComposerToolTranslate = (key: string) => key;

// info 通用工具渲染上下文类型
type AnyToolRenderContext = ToolRenderContext<
  readonly ToolStateKey[],
  readonly ToolActionKey[]
>;

// info 工具运行时槽位组件
const ComposerToolRuntimeSlot: React.FC<{
  tool: AnyToolDefinition;
  context: AnyToolRenderContext;
}> = ({ tool, context }) => {
  const Runtime = tool.composer?.runtime;
  if (!Runtime) return null;
  return <Runtime context={context} />;
};

import { useProviders } from './adapter/useProviders';

// info useProvider — 通过 providerId 从后端查询真实 Provider
const useProvider = (providerId: string | undefined) => {
  const { providers } = useProviders();
  return useMemo(
    () => ({
      provider: providerId
        ? providers.find((p) => p.id === providerId)
        : undefined,
    }),
    [providerId, providers],
  );
};

// info 工具运行时宿主组件
export const ComposerToolRuntimeHost: React.FC<
  ComposerToolRuntimeBootstrapProps
> = ({ scope, model, session }) => {
  const toolState = useComposerToolProviderState();
  const {
    addNewTopic,
    onTextChange,
    setFiles,
    setMentionedModels,
    setSelectedKnowledgeBases,
    setWebSearchEnabled,
    toolsRegistry,
  } = useComposerToolProviderDispatch();
  const launcherApiCacheRef = useRef<
    Map<string, AnyToolRenderContext['launcher']>
  >(new Map());
  const { provider } = useProvider(model?.providerId);

  // info 工具动作映射
  const toolActions = useMemo<ToolActionMap>(
    () => ({
      addNewTopic,
      onTextChange,
      setFiles,
      setMentionedModels,
      setSelectedKnowledgeBases,
      setWebSearchEnabled,
    }),
    [
      addNewTopic,
      onTextChange,
      setFiles,
      setMentionedModels,
      setSelectedKnowledgeBases,
      setWebSearchEnabled,
    ],
  );

  // info 获取当前作用域可见的工具
  const availableTools = useMemo(() => {
    return getToolsForScope(scope, { model, session });
  }, [model, scope, session]);

  // info 获取工具专属的启动器 API
  const getLauncherApiForTool = useCallback(
    (toolKey: string): AnyToolRenderContext['launcher'] => {
      const cache = launcherApiCacheRef.current;
      if (!cache.has(toolKey)) {
        cache.set(toolKey, {
          registerLaunchers: (entries) =>
            toolsRegistry.registerLaunchers(toolKey, entries),
        });
      }
      return cache.get(toolKey)!;
    },
    [toolsRegistry],
  );

  // info 构建渲染上下文
  const buildRenderContext = useCallback(
    <S extends readonly ToolStateKey[], A extends readonly ToolActionKey[]>(
      tool: ToolDefinition<S, A>,
    ): ToolRenderContext<S, A> => {
      const deps = tool.dependencies;

      const state = (deps?.state || ([] as unknown as S)).reduce(
        (acc, key) => {
          // info 泛型类型推断受限，使用 Record 断言确保运行时正确
          (acc as Record<string, unknown>)[key as string] = (
            toolState as unknown as Record<string, unknown>
          )[key as string];
          return acc;
        },
        {} as Pick<ToolStateMap, S[number]>,
      );

      const runtimeActions = (deps?.actions || ([] as unknown as A)).reduce(
        (acc, key) => {
          const actionValue = (toolActions as Record<string, unknown>)[
            key as string
          ];
          if (actionValue) {
            (acc as Record<string, unknown>)[key as string] = actionValue;
          }
          return acc;
        },
        {} as Pick<ToolActionMap, A[number]>,
      );

      return {
        scope,
        model,
        provider,
        session,
        state,
        actions: runtimeActions,
        launcher: getLauncherApiForTool(tool.key),
        t: IDENTITY_TRANSLATE,
      } as ToolRenderContext<S, A>;
    },
    [
      getLauncherApiForTool,
      model,
      provider,
      scope,
      session,
      toolActions,
      toolState,
    ],
  );

  // info 工具运行时条目
  const toolRuntimeEntries = useMemo(
    () =>
      availableTools.map((tool) => ({
        tool,
        context: buildRenderContext(tool),
      })),
    [availableTools, buildRenderContext],
  );

  // info 注册菜单项启动器
  useEffect(() => {
    const disposeCallbacks: Array<() => void> = [];

    for (const { tool, context } of toolRuntimeEntries) {
      if (tool.composer?.menuItems) {
        const launchers = tool.composer.menuItems.createItems(context);
        const dispose = toolsRegistry.registerLaunchers(tool.key, launchers);
        disposeCallbacks.push(dispose);
      }
    }

    return () => {
      disposeCallbacks.forEach((dispose) => dispose());
    };
  }, [toolRuntimeEntries, toolsRegistry]);

  return (
    <>
      {toolRuntimeEntries.map(({ tool, context }) => {
        if (!tool.composer?.runtime) return null;
        return (
          <ComposerToolRuntimeSlot
            key={`${tool.key}-composer-runtime`}
            tool={tool}
            context={context}
          />
        );
      })}
    </>
  );
};

// info 重导出核心 hooks
export { useComposerToolProviderState as useComposerToolState };
export { useComposerToolProviderDispatch as useComposerToolDispatch };
export { ComposerToolDerivedStateProvider };

// info 空操作启动器
const NOOP_LAUNCHER: AnyToolRenderContext['launcher'] = {
  registerLaunchers: () => () => undefined,
};

// info 调和上下文输入
interface ReconcileContextInputs {
  toolState: ComposerToolState;
  dispatch: ComposerToolDispatch;
  scope: ComposerToolScope;
  model?: { id: string; providerId: string; name: string };
  session?: ToolContext['session'];
  t: (key: string) => string;
}

// info 构建调和上下文（不含启动器 API）
const buildReconcileContext = (
  tool: AnyToolDefinition,
  inputs: ReconcileContextInputs,
): AnyToolRenderContext => {
  const deps = tool.dependencies;
  const state: Record<string, unknown> = {};
  for (const key of deps?.state ?? [])
    (state as Record<string, unknown>)[key as string] = (
      inputs.toolState as unknown as Record<string, unknown>
    )[key as string];
  const actions: Record<string, unknown> = {};
  for (const key of deps?.actions ?? []) {
    const value = (inputs.dispatch as unknown as Record<string, unknown>)[
      key as string
    ];
    if (value) actions[key as string] = value;
  }

  return {
    scope: inputs.scope,
    model: inputs.model,
    session: inputs.session,
    state,
    actions,
    launcher: NOOP_LAUNCHER,
    t: inputs.t,
  } as AnyToolRenderContext;
};

// info Token 调和输入
interface ComposerTokenReconcileInputs {
  scope: ComposerToolScope;
  model?: { id: string; providerId: string; name: string };
  session?: ToolContext['session'];
}

// info Token 调和 Hook
// info 返回稳定的 reconcileTokens(draft) 回调，驱动编辑器→状态同步
// info 通过 ref 读取最新状态，确保回调稳定且不陈旧
export function useComposerTokenReconcile(
  inputs: ComposerTokenReconcileInputs,
): (draftTokens: readonly ComposerSerializedToken[]) => void {
  const toolState = useComposerToolProviderState();
  const dispatch = useComposerToolProviderDispatch();
  const latestRef = useRef<ReconcileContextInputs>({
    toolState,
    dispatch,
    t: IDENTITY_TRANSLATE,
    ...inputs,
  });
  latestRef.current = {
    toolState,
    dispatch,
    t: IDENTITY_TRANSLATE,
    ...inputs,
  };

  return useCallback((draftTokens: readonly ComposerSerializedToken[]) => {
    const current = latestRef.current;
    const tokenTools = getAllTools().filter(
      (tool) =>
        tool.composer?.tokens &&
        (!tool.visibleInScopes || tool.visibleInScopes.includes(current.scope)),
    );
    for (const tool of tokenTools) {
      tool.composer?.tokens?.reconcile(
        draftTokens,
        buildReconcileContext(tool, current),
      );
    }
  }, []);
}

// info 获取排序后的启动器列表
const getSortedLaunchers = (
  triggers: ReturnType<typeof useComposerToolProviderLaunchers>,
  source?: ComposerToolLauncherActionOptions['source'],
) => {
  const launchers = triggers.getLaunchers().flatMap((launcher) => {
    if (launcher.hidden) return [];

    const matchesSource =
      !source || !launcher.sources || launcher.sources.includes(source);
    const nestedRootPanelItems =
      source === 'root-panel'
        ? (launcher.submenu ?? []).filter(
            (item) =>
              !item.hidden && (!item.sources || item.sources.includes(source)),
          )
        : [];

    return matchesSource
      ? [launcher, ...nestedRootPanelItems]
      : nestedRootPanelItems;
  });

  return launchers.sort(
    (left, right) =>
      (left.order ?? Number.MAX_SAFE_INTEGER) -
      (right.order ?? Number.MAX_SAFE_INTEGER),
  );
};

// info 将启动器转换为根面板列表项
// info 供 " + " 根面板与统一面板控制复用：点击项时派发启动器动作
export function launcherToQuickPanelItem(
  launcher: ComposerToolLauncher,
  dispatch: (
    launcher: ComposerToolLauncher,
    options: Omit<ComposerToolLauncherActionOptions, 'quickPanel'> & {
      quickPanel?: ComposerToolLauncherActionOptions['quickPanel'];
    },
  ) => void,
  inputAdapter?: QuickPanelInputAdapter,
  source: ComposerToolLauncherActionOptions['source'] = 'popover',
): QuickPanelListItem {
  return {
    id: launcher.id,
    label: launcher.label,
    description: launcher.description,
    icon: launcher.icon,
    disabled: launcher.disabled,
    searchAliases: launcher.searchAliases as readonly string[] | undefined,
    suffix: launcher.suffix,
    action: () => dispatch(launcher, { source, inputAdapter }),
  };
}

// info 启动器控制器 Hook（带 QuickPanel）
export function useComposerToolLauncherController() {
  const triggers = useComposerToolProviderLaunchers();
  const quickPanel = useQuickPanel();

  const getLaunchers = useCallback(
    (source?: ComposerToolLauncherActionOptions['source']) =>
      getSortedLaunchers(triggers, source),
    [triggers],
  );

  const dispatchLauncher = useCallback(
    (
      launcher: ComposerToolLauncher,
      options: Omit<ComposerToolLauncherActionOptions, 'quickPanel'> & {
        quickPanel?: ComposerToolLauncherActionOptions['quickPanel'];
      },
    ) => {
      launcher.action?.({
        quickPanel: options.quickPanel ?? quickPanel,
        inputAdapter: options.inputAdapter,
        triggerInfo: options.triggerInfo,
        parentPanel: options.parentPanel,
        queryAnchor: options.queryAnchor,
        searchText: options.searchText,
        source: options.source,
      });
    },
    [quickPanel],
  );

  return { getLaunchers, dispatchLauncher };
}

// info 启动器动作 Hook（独立于 QuickPanel，从 dispatch 中获取 triggers）
export function useComposerToolLauncherActions() {
  const { triggers } = useComposerToolProviderDispatch();
  const quickPanel = useOptionalQuickPanel();

  const getLaunchers = useCallback(
    (source?: ComposerToolLauncherActionOptions['source']) =>
      getSortedLaunchers(triggers, source),
    [triggers],
  );

  const dispatchLauncher = useCallback(
    (
      launcher: ComposerToolLauncher,
      options: ComposerToolLauncherActionOptions,
    ) => {
      launcher.action?.({
        quickPanel: options.quickPanel ?? quickPanel,
        inputAdapter: options.inputAdapter,
        triggerInfo: options.triggerInfo,
        parentPanel: options.parentPanel,
        queryAnchor: options.queryAnchor,
        searchText: options.searchText,
        source: options.source,
      });
    },
    [quickPanel],
  );

  return { getLaunchers, dispatchLauncher };
}

// info 启动器版本 Hook
export function useComposerToolLauncherVersion() {
  return useComposerToolProviderLaunchers().version;
}

// info 工具菜单 Props
interface ComposerToolMenuProps {
  // info 输入适配器
  inputAdapter?: QuickPanelInputAdapter;
  // info 统一面板控制
  unifiedPanelControl?: ComposerUnifiedPanelControl;
}

// info 已固定工具 ID 列表 Context
// info 用于 ComposerActiveToolControls 去重——已固定到工具栏的启动器不再在活跃控件中显示
const ComposerPinnedToolsContext = createContext<readonly string[]>([]);

// info 已固定工具 Provider
export const ComposerPinnedToolsProvider = ComposerPinnedToolsContext.Provider;

// info 获取已固定工具列表
export function useComposerPinnedTools(): readonly string[] {
  return useContext(ComposerPinnedToolsContext);
}

// info 活跃工具控件组件
// info 渲染已激活但未固定到工具栏的工具启动器为标签芯片
export const ComposerActiveToolControls: React.FC<ComposerToolMenuProps> = ({
  inputAdapter,
}) => {
  const { getLaunchers, dispatchLauncher } =
    useComposerToolLauncherController();
  const pinnedIds = useComposerPinnedTools();
  const activeLaunchers = useMemo(
    () =>
      getLaunchers('popover').filter(
        (launcher) =>
          launcher.active &&
          launcher.showInActiveControls !== false &&
          !launcher.disabled &&
          !launcher.hidden &&
          !pinnedIds.includes(launcher.id),
      ),
    [getLaunchers, pinnedIds],
  );

  if (activeLaunchers.length === 0) return null;

  return (
    <ActiveControlsContainer>
      {activeLaunchers.map((launcher) => (
        <ActiveControlChip
          key={launcher.id}
          type="button"
          disabled={launcher.disabled}
          aria-label={
            typeof launcher.label === 'string' ? launcher.label : undefined
          }
          onClick={() =>
            dispatchLauncher(launcher, { source: 'popover', inputAdapter })
          }
        >
          <ActiveControlIcon>{launcher.icon}</ActiveControlIcon>
          {launcher.suffix ? (
            <ActiveControlSuffix>{launcher.suffix}</ActiveControlSuffix>
          ) : null}
        </ActiveControlChip>
      ))}
    </ActiveControlsContainer>
  );
};

// info 工具菜单组件（"+" 按钮）
export const ComposerToolMenu: React.FC<ComposerToolMenuProps> = ({
  unifiedPanelControl,
}) => {
  if (!unifiedPanelControl?.available) return null;

  return (
    <Tooltip title={'输入快捷面板'} placement="top">
      <MenuButton
        type="button"
        aria-label={'输入快捷面板'}
        onClick={() => unifiedPanelControl.open()}
      >
        <PlusOutlined style={{ fontSize: 18 }} />
      </MenuButton>
    </Tooltip>
  );
};

// info 样式组件

const ActiveControlsContainer = styled.div`
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
`;

const ActiveControlChip = styled.button`
  display: flex;
  height: 28px;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  border-radius: 9999px;
  padding: 0 8px;
  font-size: 12px;
  font-weight: 500;
  background-color: rgba(0, 0, 0, 0.04);
  color: rgba(0, 0, 0, 0.45);
  border: none;
  cursor: pointer;
  transition:
    background-color 0.2s,
    color 0.2s;

  &:hover {
    background-color: rgba(0, 0, 0, 0.08);
    color: rgba(0, 0, 0, 0.88);
  }

  &:disabled {
    pointer-events: none;
    opacity: 0.4;
  }
`;

const ActiveControlIcon = styled.span`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  color: rgba(0, 0, 0, 0.45);

  svg {
    width: 16px;
    height: 16px;
  }
`;

const ActiveControlSuffix = styled.span`
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const MenuButton = styled.button`
  display: flex;
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  border: none;
  background: transparent;
  color: var(--text-tertiary, hsl(220 10% 65%));
  cursor: pointer;
  transition:
    background-color 0.2s,
    color 0.2s;

  &:hover {
    background-color: var(--hover-bg, hsl(220 20% 92%));
    color: var(--card-foreground, hsl(220 15% 15%));
  }
`;
