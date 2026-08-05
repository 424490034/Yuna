// info Composer 工具状态管理 Provider
// info 提供工具状态、派发动作、启动器注册表等核心能力

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ComposerToolLauncher } from '../toolLauncher';

// info 附件类型（与 Inputbar 的 FileUIPart 兼容）
export interface ComposerAttachment {
  // info 附件唯一标识
  uid: string;
  // info 兼容 FileUIPart 的 uid 别名
  id: string;
  // info 文件名
  name: string;
  // info 文件大小
  size: number;
  // info 文件类型
  type: string;
  // info 原始 File 对象引用（供发送时获取本地路径或 base64，运行时附件必填，草稿缓存附件可缺省）
  file?: File;
  // info 已解析的本地文件绝对路径（优先于 file 引用，供视觉/处理工具按路径读取）
  path?: string;
}

// info 知识库类型（简化版）
export interface KnowledgeBase {
  // info 知识库唯一标识
  id: string;
  // info 知识库名称
  name: string;
}

// info 模型类型（简化版）
export interface Model {
  // info 模型唯一标识
  id: string;
  // info 提供商标识
  providerId: string;
  // info 模型名称
  name: string;
}

// info 工具状态接口（只读）
export interface ComposerToolState {
  // info 附件文件列表
  files: ComposerAttachment[];
  // info 当前发送选中的模型
  mentionedModels: Model[];
  // info 选中的知识库
  selectedKnowledgeBases: KnowledgeBase[];
  // info 是否展开
  isExpanded: boolean;
  // info 是否可添加图片文件（派生状态）
  couldAddImageFile: boolean;
  // info 支持的文件扩展名（派生状态）
  extensions: string[];
  // info 当前作用域可选的知识库（派生状态）
  selectableKnowledgeBases: KnowledgeBase[];
  // info 网络搜索是否启用
  webSearchEnabled: boolean;
}

// info 工具注册表 API
export interface ComposerToolsRegistryApi {
  // info 注册启动器
  registerLaunchers: (toolKey: string, entries: ComposerToolLauncher[]) => () => void;
}

// info 启动器 API
export interface ComposerToolLaunchersApi {
  // info 获取所有启动器
  getLaunchers: () => ComposerToolLauncher[];
  // info 版本号
  version: number;
}

// info 派发动作接口
export interface ComposerToolDispatch {
  // info 设置文件
  setFiles: React.Dispatch<React.SetStateAction<ComposerAttachment[]>>;
  // info 设置选中的模型
  setMentionedModels: React.Dispatch<React.SetStateAction<Model[]>>;
  // info 设置选中的知识库
  setSelectedKnowledgeBases: React.Dispatch<React.SetStateAction<KnowledgeBase[]>>;
  // info 设置展开状态
  setIsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  // info 设置网络搜索启用状态
  setWebSearchEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  // info 添加新话题
  addNewTopic: () => void;
  // info 文本变更
  onTextChange: (updater: string | ((prev: string) => string)) => void;
  // info 工具注册表
  toolsRegistry: ComposerToolsRegistryApi;
  // info 启动器 API
  triggers: ComposerToolLaunchersApi;
}

// info 组合上下文类型
export type ComposerToolContextValue = ComposerToolState & ComposerToolDispatch;

// info Context 定义
const ComposerToolStateContext = createContext<ComposerToolState | undefined>(undefined);
const ComposerToolDispatchContext = createContext<ComposerToolDispatch | undefined>(undefined);
const ComposerToolLaunchersContext = createContext<ComposerToolLaunchersApi | undefined>(undefined);

// info 空数组常量
const EMPTY_EXTENSIONS: string[] = [];
const EMPTY_KNOWLEDGE_BASES: KnowledgeBase[] = [];
const EMPTY_FILES: ComposerAttachment[] = [];
const EMPTY_MODELS: Model[] = [];

// info 获取工具状态
export function useComposerToolProviderState(): ComposerToolState {
  const context = useContext(ComposerToolStateContext);
  if (!context) {
    throw new Error('useComposerToolProviderState 必须在 ComposerToolProvider 内使用');
  }
  return context;
}

// info 获取工具派发
export function useComposerToolProviderDispatch(): ComposerToolDispatch {
  const context = useContext(ComposerToolDispatchContext);
  if (!context) {
    throw new Error('useComposerToolProviderDispatch 必须在 ComposerToolProvider 内使用');
  }
  return context;
}

// info 获取启动器 API
export function useComposerToolProviderLaunchers(): ComposerToolLaunchersApi {
  const context = useContext(ComposerToolLaunchersContext);
  if (!context) {
    throw new Error('useComposerToolProviderLaunchers 必须在 ComposerToolProvider 内使用');
  }
  return context;
}

// info Provider Props
interface ComposerToolProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info 初始状态
  initialState?: Partial<{
    files: ComposerAttachment[];
    mentionedModels: Model[];
    selectedKnowledgeBases: KnowledgeBase[];
    isExpanded: boolean;
    couldAddImageFile: boolean;
    extensions: string[];
    selectableKnowledgeBases: KnowledgeBase[];
    webSearchEnabled: boolean;
  }>;
  // info 外部动作
  actions: {
    addNewTopic: () => void;
    onTextChange: (updater: string | ((prev: string) => string)) => void;
  };
}

// info 工具 Provider 组件
export const ComposerToolProvider: React.FC<ComposerToolProviderProps> = ({
  children,
  initialState,
  actions,
}) => {
  // info 核心状态
  const [files, setComposerFiles] = useState<ComposerAttachment[]>(
    initialState?.files ?? EMPTY_FILES,
  );
  const [mentionedModels, setMentionedModels] = useState<Model[]>(
    initialState?.mentionedModels ?? EMPTY_MODELS,
  );
  const [selectedKnowledgeBases, setSelectedKnowledgeBases] = useState<KnowledgeBase[]>(
    initialState?.selectedKnowledgeBases ?? [],
  );
  const [isExpanded, setIsExpanded] = useState(
    initialState?.isExpanded ?? false,
  );
  const [webSearchEnabled, setWebSearchEnabled] = useState(
    initialState?.webSearchEnabled ?? false,
  );

  // info 派生状态
  const couldAddImageFile = initialState?.couldAddImageFile ?? false;
  const extensions = initialState?.extensions ?? EMPTY_EXTENSIONS;
  const selectableKnowledgeBases =
    initialState?.selectableKnowledgeBases ?? EMPTY_KNOWLEDGE_BASES;

  // info 启动器注册表
  const launcherRegistryRef = useRef<
    Map<string, { entries: ComposerToolLauncher[] }>
  >(new Map());
  const [launcherVersion, setLauncherVersion] = useState(0);
  const launcherVersionRef = useRef(launcherVersion);
  launcherVersionRef.current = launcherVersion;

  // info 获取所有启动器
  const getComposerToolLaunchers = useCallback((): ComposerToolLauncher[] => {
    const allEntries: ComposerToolLauncher[] = [];
    launcherRegistryRef.current.forEach((registration) => {
      allEntries.push(...registration.entries);
    });
    return allEntries;
  }, []);

  // info 注册启动器
  const registerLaunchers = useCallback(
    (toolKey: string, entries: ComposerToolLauncher[]) => {
      const registration = { entries };
      launcherRegistryRef.current.set(toolKey, registration);
      setLauncherVersion((version) => version + 1);
      return () => {
        if (launcherRegistryRef.current.get(toolKey) !== registration) return;
        launcherRegistryRef.current.delete(toolKey);
        setLauncherVersion((version) => version + 1);
      };
    },
    [],
  );

  // info 稳定化父组件动作（防止因父组件引用变化导致 dispatch context 更新）
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  }, [actions]);

  const stableActions = useMemo(
    () => ({
      addNewTopic: () => actionsRef.current.addNewTopic(),
      onTextChange: (updater: string | ((prev: string) => string)) =>
        actionsRef.current.onTextChange(updater),
    }),
    [],
  );

  // info 稳定化 setFiles
  const setFiles = useCallback<React.Dispatch<React.SetStateAction<ComposerAttachment[]>>>(
    (nextFiles) => {
      setComposerFiles((previousFiles) =>
        typeof nextFiles === 'function' ? nextFiles(previousFiles) : nextFiles,
      );
    },
    [],
  );

  // info 状态值
  const stateValue = useMemo<ComposerToolState>(
    () => ({
      files,
      mentionedModels,
      selectedKnowledgeBases,
      isExpanded,
      couldAddImageFile,
      extensions,
      selectableKnowledgeBases,
      webSearchEnabled,
    }),
    [
      files,
      mentionedModels,
      selectedKnowledgeBases,
      isExpanded,
      couldAddImageFile,
      extensions,
      selectableKnowledgeBases,
      webSearchEnabled,
    ],
  );

  // info 工具注册表 API
  const toolsRegistryApi = useMemo<ComposerToolsRegistryApi>(
    () => ({ registerLaunchers }),
    [registerLaunchers],
  );

  // info 启动器 API（给 Composer 组件使用）
  const triggersApi = useMemo<ComposerToolLaunchersApi>(
    () => ({
      getLaunchers: getComposerToolLaunchers,
      version: launcherVersion,
    }),
    [getComposerToolLaunchers, launcherVersion],
  );

  // info 稳定化启动器 API（version 通过 getter 延迟读取）
  const stableTriggersApi = useMemo<ComposerToolLaunchersApi>(
    () => ({
      getLaunchers: getComposerToolLaunchers,
      get version() {
        return launcherVersionRef.current;
      },
    }),
    [getComposerToolLaunchers],
  );

  // info 派发值
  const dispatchValue = useMemo<ComposerToolDispatch>(
    () => ({
      setFiles,
      setMentionedModels,
      setSelectedKnowledgeBases,
      setIsExpanded,
      setWebSearchEnabled,
      ...stableActions,
      toolsRegistry: toolsRegistryApi,
      triggers: stableTriggersApi,
    }),
    [
      setFiles,
      setMentionedModels,
      setSelectedKnowledgeBases,
      setIsExpanded,
      setWebSearchEnabled,
      stableActions,
      toolsRegistryApi,
      stableTriggersApi,
    ],
  );

  return (
    <ComposerToolStateContext.Provider value={stateValue}>
      <ComposerToolDispatchContext.Provider value={dispatchValue}>
        <ComposerToolLaunchersContext.Provider value={triggersApi}>
          {children}
        </ComposerToolLaunchersContext.Provider>
      </ComposerToolDispatchContext.Provider>
    </ComposerToolStateContext.Provider>
  );
};

// info 派生状态 Provider Props
interface ComposerToolDerivedStateProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info 是否可添加图片
  couldAddImageFile: boolean;
  // info 支持的文件扩展名
  extensions: string[];
  // info 可选知识库
  selectableKnowledgeBases?: KnowledgeBase[];
}

// info 派生状态 Provider 组件
// info 用于在 Composer 树中覆盖派生状态（couldAddImageFile、extensions、selectableKnowledgeBases）
export const ComposerToolDerivedStateProvider: React.FC<
  ComposerToolDerivedStateProviderProps
> = ({ children, couldAddImageFile, extensions, selectableKnowledgeBases }) => {
  const state = useComposerToolProviderState();
  const stateValue = useMemo<ComposerToolState>(
    () => ({
      ...state,
      couldAddImageFile,
      extensions,
      selectableKnowledgeBases: selectableKnowledgeBases ?? state.selectableKnowledgeBases,
    }),
    [couldAddImageFile, extensions, selectableKnowledgeBases, state],
  );

  return (
    <ComposerToolStateContext.Provider value={stateValue}>
      {children}
    </ComposerToolStateContext.Provider>
  );
};