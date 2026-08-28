// info Composer 编辑器表面组件
// info 参考 ComposerSurface 适配
// info 提供 Tiptap 编辑器实例、Token 管理、拖拽/粘贴处理、发送/暂停等核心功能

import type React from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useEditor } from '@tiptap/react';
import { EditorContent } from '@tiptap/react';
import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';
import { Button, Tooltip } from 'antd';
// info 主题化反馈实例（message 跟随局部主题）
import { useAiSharedStatic } from '../../../providers/useAiSharedStatic';
import {
  ArrowUp,
  CirclePause,
  Maximize2,
  Minimize2,
  Pencil,
  X,
} from 'lucide-react';
import styled from 'styled-components';

import type {
  ComposerDraftToken,
  ComposerSerializedDraft,
  ComposerSerializedToken,
  ComposerTokenAttrs,
} from './types';
import type { ComposerAttachment } from './toolRuntime/ComposerToolRuntimeProvider';
import { createComposerEditorPreset } from './composerPreset';
import { serializeComposerDocument } from './draft/serialize';
import { createComposerDocumentContent } from './draft/deserialize';
import { COMPOSER_TOKEN_NODE_NAME } from './tokenNode';
import { handlePaste } from './paste/pasteHandler';
import { handleDragDrop } from './drag/dragHandler';
import {
  createComposerAttachmentFromFile,
  createLongTextAttachment,
  createPastedImageAttachment,
} from './adapter/fileUtils';
import {
  useComposerEditorFrameSizing,
  COMPOSER_EDITOR_COLLAPSED_MAX_HEIGHT_CLASS,
  COMPOSER_EDITOR_EXPANDED_MAX_HEIGHT_CLASS,
} from './useComposerEditorFrameSizing';
import { useCompactComposerPresentation } from './useCompactComposerPresentation';
import type { InputHistoryDirection } from './inputHistoryNavigation';
import { shouldHandleInputHistoryNavigation } from './inputHistoryNavigation';
import {
  createPromptVariableContent,
  getSelectedPromptVariableToken,
  selectPromptVariableToken,
  tokenizePromptVariablesInEditor,
  updateSelectedPromptVariableToken,
} from './promptVariables';
import type { QuickPanelInputAdapter } from './quickPanel/types';
import { useOptionalQuickPanel } from './quickPanel/useQuickPanel';
import { QuickPanelView } from './quickPanel/QuickPanelView';
import type { QuickPanelListItem } from './quickPanel/types';
import type { ComposerSuggestionSource } from './suggestionExtension';
import type { SuggestionActiveChangeOptions } from './suggestionExtension';
import type { SuggestionKeyDownProps } from '@tiptap/suggestion';
import type { QuickPanelItem } from './quickPanel/suggestionItem';
import type { ComposerToolLauncher } from './toolLauncher';

// info 简化的 className 合并工具
function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

// info 输入最大长度
const COMPOSER_INPUT_MAX_LENGTH = 100000;

// info 编辑边框高亮动画时长（毫秒）
const COMPOSER_EDITING_BORDER_HIGHLIGHT_MS = 900;

// info 发送快捷键类型
type SendMessageShortcut =
  'Enter' | 'Ctrl+Enter' | 'Command+Enter' | 'Alt+Enter' | 'Shift+Enter';

// info Composer 编辑器表面动作接口
export interface ComposerSurfaceActions {
  // info 聚焦编辑器
  focus: (position?: 'start' | 'end' | 'all' | number | boolean | null) => void;
  // info 文本变更
  onTextChange: (updater: string | ((prev: string) => string)) => void;
  // info 替换草稿
  replaceDraft: (draft: ComposerSerializedDraft) => void;
  // info 切换展开/折叠
  toggleExpanded: (nextState?: boolean) => void;
  // info 移除 Token
  removeToken: (tokenId: string) => void;
  // info 插入 Token
  insertToken: (token: ComposerDraftToken) => void;
  // info 在光标处插入纯文本（FileSupportTags 等智能标签使用）
  insertText: (text: string) => void;
  // info 获取当前草稿
  getDraft: () => ComposerSerializedDraft;
}

// info 编辑状态
export interface ComposerSurfaceEditingState {
  // info 消息 ID
  messageId: string;
  // info 高亮键
  highlightKey?: number;
  // info 取消编辑回调
  onCancel: () => void;
  // info 定位消息回调
  onLocate?: () => void;
}

// info 统一面板控制接口（renderLeftControls 第二参数）
export interface ComposerSurfaceUnifiedPanelControl {
  // info 面板是否可用
  available: boolean;
  // info 打开指定启动器面板（launcherId 感知）
  open: (options?: { launcherId?: string; searchText?: string }) => void;
}

// info Composer 编辑器表面组件 Props
export interface ComposerSurfaceProps {
  // info 当前文本
  text: string;
  // info 文本变更回调
  onTextChange: (text: string) => void;
  // info Token 列表
  tokens: readonly ComposerDraftToken[];
  // info 草稿 Token 列表
  draftTokens?: readonly ComposerSerializedToken[];
  // info 管理的 Token 种类
  managedTokenKinds: readonly ComposerDraftToken['kind'][];
  // info Token 变更回调
  onTokensChange: (tokens: readonly ComposerSerializedToken[]) => void;
  // info 占位符文本
  placeholder: string;
  // info 发送是否禁用
  sendDisabled: boolean;
  // info 发送禁用原因
  sendBlockedReason?: string;
  // info 是否正在加载（流式输出中）
  isLoading: boolean;
  // info 发送草稿回调
  onSendDraft: (draft: ComposerSerializedDraft) => void | Promise<void>;
  // info 暂停回调
  onPause: () => void | Promise<void>;
  // info 支持的文件扩展名
  supportedExts: string[];
  // info 设置附件文件
  setFiles: React.Dispatch<React.SetStateAction<unknown[]>>;
  // info 文件数量
  filesCount: number;
  // info 是否已展开
  isExpanded: boolean;
  // info 展开状态变更回调
  onExpandedChange: (expanded: boolean) => void;
  // info 是否启用快捷面板
  quickPanelEnabled: boolean;
  // info 是否启用拖放
  enableDragDrop: boolean;
  // info 是否启用拼写检查
  enableSpellCheck: boolean;
  // info 是否可编辑
  editable?: boolean;
  // info 字体大小
  fontSize: number;
  // info 是否窄屏模式
  narrowMode: boolean;
  // info 聚焦回调
  onFocus?: () => void;
  // info 动作变更回调
  onActionsChange?: (actions: ComposerSurfaceActions) => void;
  // info 输入历史是否活跃
  isInputHistoryActive?: boolean;
  // info 输入历史导航回调
  onInputHistoryNavigate?: (direction: InputHistoryDirection) => boolean;
  // info 编辑状态
  editingState?: ComposerSurfaceEditingState;
  // info 队列内容（停靠在输入框上方）
  queueContent?: React.ReactNode;
  // info 是否紧凑单行模式
  compactWhenSingleLine?: boolean;
  // info 渲染紧凑模式控件
  renderCompactControls?: (
    inputAdapter?: QuickPanelInputAdapter,
  ) => React.ReactNode;
  // info 发送附件元素
  sendAccessory?: React.ReactNode;
  // info 延迟初始化快捷面板
  deferQuickPanel?: boolean;
  // info 渲染左侧控件（ChatComposer 传入）
  renderLeftControls?: (
    inputAdapter?: QuickPanelInputAdapter,
    unifiedPanelControl?: ComposerSurfaceUnifiedPanelControl,
  ) => React.ReactNode;
  // info 渲染底部控件（ChatComposer 传入）
  renderBelowControls?: (
    inputAdapter?: QuickPanelInputAdapter,
  ) => React.ReactNode;
  // info 建议来源（ChatComposer 传入：/ @ # $ 触发面板）
  suggestionSources?: readonly ComposerSuggestionSource[];
  // info 知识库标记解析器（ChatComposer 传入）
  resolveKnowledgeBaseMarker?: (id: string) => unknown;
  // info 获取工具启动器（ChatComposer 传入）
  getToolLaunchers?: () => unknown[];
  // info 工具启动器版本（ChatComposer 传入）
  toolLaunchersVersion?: number;
  // info 根面板引导项（ChatComposer 传入）
  rootPanelLeadingItems?: unknown[];
  // info 根面板附加项（ChatComposer 传入）
  rootPanelAdditionalItems?: unknown[];
  // info 工具启动器选择回调（ChatComposer 传入）
  onToolLauncherSelect?: (launcher: unknown, options?: unknown) => void;
  // info 快捷面板打开回调（ChatComposer 传入）
  onQuickPanelOpen?: () => void;
  // info 文件粘贴回调（默认加入附件列表）
  onFilePaste?: (attachment: ComposerAttachment) => void;
  // info 文件拖放回调（默认加入附件列表）
  onFileDrop?: (attachment: ComposerAttachment) => void;
  // info 长文本粘贴回调（默认走 FileCreateTemp 保存为附件）
  onLongTextPaste?: (text: string) => Promise<void> | void;
  // info 剪贴板图片粘贴回调（默认走 FileSavePastedImage 保存为附件）
  onClipboardImagePaste?: (blob: Blob) => Promise<void> | void;
  // info 不支持的文件提示回调（默认警告）
  onUnsupportedFile?: (fileName: string) => void;
  // info 输入最大字符数（默认 2000，超出后发送禁用并在计数处高亮）
  maxLength?: number;
}

// info 发送快捷键检测
function isComposerSendKeyPressed(
  event: KeyboardEvent,
  shortcut: SendMessageShortcut,
): boolean {
  switch (shortcut) {
    case 'Enter':
      return (
        !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
      );
    case 'Ctrl+Enter':
      return (
        event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey
      );
    case 'Command+Enter':
      return (
        event.metaKey && !event.shiftKey && !event.ctrlKey && !event.altKey
      );
    case 'Alt+Enter':
      return (
        event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey
      );
    case 'Shift+Enter':
      return (
        event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
      );
  }
}

// info 获取 Token ID 集合
function getTokenIds(tokens: readonly ComposerDraftToken[]): Set<string> {
  return new Set(tokens.map((token) => token.id));
}

// info 将 suggestion 数据项转换为面板列表项
// info action 委托给 suggestion command（command 内部完成触发范围删除与 token 插入）
function toQuickPanelListItem(
  item: QuickPanelItem,
  command: (item: QuickPanelItem) => void,
): QuickPanelListItem {
  return {
    id: item.id,
    label: item.label,
    description: item.description,
    icon: item.icon,
    disabled: item.disabled,
    action: () => command(item),
  };
}

// info 获取追踪用 Token 签名
function getTrackedTokenSignature(
  tokens: readonly ComposerSerializedToken[],
): string {
  const inputKinds = new Set([
    'file',
    'model',
    'knowledge',
    'promptVariable',
    'quote',
    'folder',
    'skill',
    'agent',
    'link',
    'reference',
  ]);
  return tokens
    .filter((token) => inputKinds.has(token.kind))
    .map((token) =>
      JSON.stringify([
        token.kind,
        token.id,
        token.label,
        token.icon,
        token.description,
        token.index,
        token.textOffset,
        token.promptText,
        token.payload,
      ]),
    )
    .join('\n');
}

// info 移除编辑器中的 Token 节点
function removeComposerTokens(
  editor: Editor,
  shouldRemove: (token: ComposerSerializedToken) => boolean,
): void {
  const ranges: Array<{ from: number; to: number }> = [];

  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== COMPOSER_TOKEN_NODE_NAME) return;
    // info 直接从节点属性构造 token 用于判断
    const attrs = node.attrs as Record<string, unknown>;
    const token: ComposerSerializedToken = {
      id: typeof attrs.id === 'string' ? attrs.id : '',
      kind: (typeof attrs.kind === 'string'
        ? attrs.kind
        : 'file') as ComposerSerializedToken['kind'],
      textOffset: 0,
      index: 0,
      label: typeof attrs.label === 'string' ? attrs.label : '',
      promptText:
        typeof attrs.promptText === 'string' ? attrs.promptText : undefined,
      icon: typeof attrs.icon === 'string' ? attrs.icon : undefined,
      description:
        typeof attrs.description === 'string' ? attrs.description : undefined,
      payload: attrs.payload,
    };
    if (shouldRemove(token)) {
      ranges.push({ from: position, to: position + node.nodeSize });
    }
  });

  if (!ranges.length) return;

  const transaction = editor.state.tr;
  for (const range of ranges.reverse()) {
    transaction.delete(range.from, range.to);
  }
  editor.view.dispatch(transaction);
}

// info 在光标处插入 Token
function insertComposerTokenAtCursor(
  editor: Editor,
  token: ComposerDraftToken,
  options: { insertSeparator?: boolean } = {},
): void {
  // info 确保 promptText 为字符串（tiptap attrs 要求 string 类型）
  const chain = editor
    .chain()
    .focus()
    .insertComposerToken({
      ...token,
      promptText: token.promptText ?? '',
    } as ComposerTokenAttrs);
  if (options.insertSeparator === false) {
    chain.run();
    return;
  }

  chain.insertContent(' ').run();
}

// info 添加缺失的 Token
function addMissingToken(
  editor: Editor,
  token: ComposerDraftToken,
  existingTokens: readonly ComposerSerializedToken[],
): void {
  if (existingTokens.some((existing) => existing.id === token.id)) return;
  insertComposerTokenAtCursor(editor, token);
}

// info 检查光标前是否有 Token 节点
function hasComposerTokenBeforeSelection(editor: Editor): boolean {
  const selection = editor.state.selection;
  const selectedNode = (selection as { node?: { type?: { name?: string } } })
    .node;
  if (selectedNode?.type?.name === COMPOSER_TOKEN_NODE_NAME) return true;
  if (!selection.empty) return false;

  return selection.$from.nodeBefore?.type.name === COMPOSER_TOKEN_NODE_NAME;
}

// info 获取光标选择状态
function getComposerSelectionState(
  view: EditorView,
  key: 'ArrowUp' | 'ArrowDown',
  isInputHistoryActive: boolean,
): { isAllSelected: boolean; isCursorAtHistoryBoundary: boolean } {
  const { doc, selection } = view.state;
  const lastSelectablePosition = Math.max(1, doc.content.size - 1);
  const isCursorAtEnd =
    selection.empty && selection.from === lastSelectablePosition;
  let isCursorAtHistoryBoundary = false;

  if (isCursorAtEnd) {
    if (key === 'ArrowUp' && isInputHistoryActive) {
      isCursorAtHistoryBoundary = true;
    }
  } else {
    const topLevelBlockIndex = selection.$head.index(0);
    const isAtDocumentEdgeBlock =
      key === 'ArrowUp'
        ? topLevelBlockIndex === 0
        : topLevelBlockIndex === doc.childCount - 1;
    const direction = key === 'ArrowUp' ? 'up' : 'down';
    isCursorAtHistoryBoundary =
      isAtDocumentEdgeBlock && view.endOfTextblock(direction);
  }

  return {
    isAllSelected:
      !selection.empty &&
      selection.from <= 1 &&
      selection.to >= lastSelectablePosition,
    isCursorAtHistoryBoundary,
  };
}

// info 简化的超时定时器管理
function useSimpleTimer() {
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const setTimeoutTimer = useCallback(
    (key: string, callback: () => void, ms: number) => {
      const existing = timersRef.current.get(key);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(callback, ms);
      timersRef.current.set(key, timer);
      return () => {
        if (timersRef.current.get(key) === timer) {
          clearTimeout(timer);
          timersRef.current.delete(key);
        }
      };
    },
    [],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return { setTimeoutTimer };
}

// info 发送按钮样式组件
const SendButton = styled.button<{ disabled?: boolean }>`
  display: flex;
  width: 30px;
  height: 30px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: none;
  background: ${({ disabled }) => (disabled ? 'var(--background-secondary)' : 'var(--primary)')};
  color: ${({ disabled }) => (disabled ? 'var(--text-tertiary)' : 'var(--text-on-primary)')};
  cursor: ${({ disabled }) => (disabled ? 'not-allowed' : 'pointer')};
  transition:
    background-color 0.2s,
    color 0.2s;

  &:hover {
    background: ${({ disabled }) => (disabled ? 'var(--background-secondary)' : 'var(--primary-hover)')};
  }
`;

// info Composer 编辑器表面组件
const ComposerSurface: React.FC<ComposerSurfaceProps> = ({
  text,
  onTextChange,
  tokens,
  draftTokens,
  managedTokenKinds,
  onTokensChange,
  placeholder,
  sendDisabled,
  sendBlockedReason,
  isLoading,
  onSendDraft,
  onPause,
  supportedExts: _supportedExts,
  setFiles,
  filesCount,
  isExpanded,
  onExpandedChange,
  quickPanelEnabled,
  enableDragDrop: _enableDragDrop,
  enableSpellCheck,
  editable = true,
  fontSize,
  narrowMode: _narrowMode,
  onFocus,
  onActionsChange,
  isInputHistoryActive = false,
  onInputHistoryNavigate,
  editingState,
  queueContent,
  compactWhenSingleLine = false,
  renderCompactControls,
  sendAccessory,
  renderLeftControls,
  renderBelowControls,
  suggestionSources,
  resolveKnowledgeBaseMarker: _resolveKnowledgeBaseMarker,
  getToolLaunchers,
  toolLaunchersVersion: _toolLaunchersVersion,
  rootPanelLeadingItems: _rootPanelLeadingItems,
  rootPanelAdditionalItems: _rootPanelAdditionalItems,
  onToolLauncherSelect,
  onQuickPanelOpen,
  onFilePaste,
  onFileDrop,
  onLongTextPaste,
  onClipboardImagePaste,
  onUnsupportedFile,
  maxLength = 2000,
}) => {
  const { setTimeoutTimer } = useSimpleTimer();
  // info 主题化消息提示实例（跟随局部主题）
  const { message } = useAiSharedStatic();

  // info 编辑器引用
  const editorRef = useRef<Editor | null>(null);
  const textRef = useRef(text);
  const pendingLocalTextEchoRef = useRef<string | null>(null);
  // info 本地输入回显渲染标记：onUpdate 触发后本次渲染的 text 来自用户输入（编辑器已最新），
  // info 同步 effect 读到该标记时跳过 setContent——避免外部受控 text 回写重建文档重置光标
  const isLocalEchoRenderRef = useRef(false);
  const isSyncingTokensRef = useRef(false);
  const trackedTokenSignatureRef = useRef('');
  const tokenByIdRef = useRef(new Map<string, ComposerDraftToken>());
  const sendDisabledRef = useRef(sendDisabled);
  const sendBlockedReasonRef = useRef(sendBlockedReason);
  const filesCountRef = useRef(filesCount);
  const isExpandedRef = useRef(isExpanded);
  const isInputHistoryActiveRef = useRef(isInputHistoryActive);
  const onInputHistoryNavigateRef = useRef(onInputHistoryNavigate);
  const onSendDraftRef = useRef(onSendDraft);
  const setFilesRef = useRef(setFiles);
  const pointerDownVersionRef = useRef(0);
  const managedTokenKindSet = useMemo(
    () => new Set(managedTokenKinds),
    [managedTokenKinds],
  );

  // info 编辑边框高亮
  const [isEditingBorderHighlighted, setEditingBorderHighlighted] =
    useState(false);
  const editingHighlightKey = editingState?.highlightKey;

  // info 同步 refs
  useLayoutEffect(() => {
    isExpandedRef.current = isExpanded;
    filesCountRef.current = filesCount;
    sendDisabledRef.current = sendDisabled;
    sendBlockedReasonRef.current = sendBlockedReason;
    isInputHistoryActiveRef.current = isInputHistoryActive;
    onInputHistoryNavigateRef.current = onInputHistoryNavigate;
    onSendDraftRef.current = onSendDraft;
    setFilesRef.current = setFiles;
  }, [
    filesCount,
    isExpanded,
    isInputHistoryActive,
    onInputHistoryNavigate,
    onSendDraft,
    sendBlockedReason,
    sendDisabled,
    setFiles,
  ]);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    tokenByIdRef.current = new Map(tokens.map((token) => [token.id, token]));
  }, [tokens]);

  // info 监听全局 pointerdown 追踪版本号
  useEffect(() => {
    const handlePointerDown = () => {
      pointerDownVersionRef.current += 1;
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    return () =>
      document.removeEventListener('pointerdown', handlePointerDown, true);
  }, []);

  // info 编辑高亮动画
  useEffect(() => {
    if (editingHighlightKey === undefined) {
      setEditingBorderHighlighted(false);
      return;
    }

    setEditingBorderHighlighted(true);

    return setTimeoutTimer(
      'composerEditingBorderHighlight',
      () => setEditingBorderHighlighted(false),
      COMPOSER_EDITING_BORDER_HIGHLIGHT_MS,
    );
  }, [editingHighlightKey, setTimeoutTimer]);

  // info 显示发送禁用原因（toast 提示，与项目其他消息提示保持一致）
  const showBlockedSendReason = useCallback(() => {
    if (sendBlockedReasonRef.current) {
      message.warning(sendBlockedReasonRef.current);
    }
  }, [message]);

  // info 新增附件到列表（统一入口，供粘贴/拖放回调使用）
  const addAttachment = useCallback((attachment: ComposerAttachment) => {
    setFilesRef.current((prev) => [
      ...(prev as ComposerAttachment[]),
      attachment,
    ]);
  }, []);

  // info 文件粘贴/拖放处理：解析本地路径生成附件
  const handleAddFile = useCallback(
    (file: File) => {
      const attachment = createComposerAttachmentFromFile(file);
      if (onFilePaste || onFileDrop) {
        // info 上层提供了自定义回调则交给上层
        (onFilePaste ?? onFileDrop)?.(attachment);
      } else {
        addAttachment(attachment);
      }
    },
    [onFilePaste, onFileDrop, addAttachment],
  );

  // info 长文本粘贴处理：后端保存为临时文件并生成附件
  const handleLongTextPaste = useCallback(
    (text: string) => {
      const run = async () => {
        const attachment = await createLongTextAttachment(text);
        if (attachment) {
          if (onLongTextPaste) {
            await onLongTextPaste(text);
            return;
          }
          addAttachment(attachment);
        }
      };
      void run();
    },
    [onLongTextPaste, addAttachment],
  );

  // info 剪贴板图片粘贴处理：后端保存为图片文件并生成附件
  const handleClipboardImagePaste = useCallback(
    (blob: Blob) => {
      const run = async () => {
        if (onClipboardImagePaste) {
          await onClipboardImagePaste(blob);
          return;
        }
        const attachment = await createPastedImageAttachment(blob);
        if (attachment) addAttachment(attachment);
      };
      void run();
    },
    [onClipboardImagePaste, addAttachment],
  );

  // info 不支持的文件提示
  const handleUnsupportedFile = useCallback(
    (fileName: string) => {
      if (onUnsupportedFile) {
        onUnsupportedFile(fileName);
        return;
      }
      console.warn(`不支持的文件类型: ${fileName}`);
    },
    [onUnsupportedFile],
  );

  // info 应用文本到编辑器
  const applyComposerText = useCallback(
    (nextText: string) => {
      const limitedText = nextText.slice(0, COMPOSER_INPUT_MAX_LENGTH);
      const editor = editorRef.current;
      const currentText =
        editor && !editor.isDestroyed
          ? serializeComposerDocument(editor).text
          : textRef.current;
      if (limitedText === currentText) return;
      textRef.current = limitedText;
      pendingLocalTextEchoRef.current = limitedText;
      onTextChange(limitedText);
      editor?.commands.setContent(createPromptVariableContent(limitedText), {
        emitUpdate: false,
      });
    },
    [onTextChange],
  );

  // info 聚焦编辑器
  const focusEditor = useCallback(
    (position?: 'start' | 'end' | 'all' | number | boolean | null) => {
      editorRef.current?.commands.focus(position);
    },
    [],
  );

  // info 是否正在输入法组合输入
  const isEditorComposing = useCallback(
    () => editorRef.current?.view.composing ?? false,
    [],
  );

  // info 编辑器框架尺寸管理
  const {
    compactEditorContentStyle,
    compactFrameStyle,
    editorContentStyle,
    editorElementStyle,
    frameRef,
    frameStyle,
    handleResizeKeyDown,
    handleTransitionEnd,
    hasCustomHeight,
    isResizing: isEditorResizing,
    maxHeight: editorMaxHeight,
    minHeight: editorMinHeight,
    resizeHandleValue,
    restoreDefaultHeight,
    startResize: startEditorResize,
    toggleExpanded: toggleEditorExpanded,
  } = useComposerEditorFrameSizing({
    fontSize,
    isExpanded,
    onExpandedChange,
    focusEditor,
    setTimeoutTimer,
  });

  // info 紧凑模式
  const { isCompact, requestMeasurement: requestCompactMeasurement } =
    useCompactComposerPresentation({
      enabled: compactWhenSingleLine && !hasCustomHeight,
      frameRef,
      isComposing: isEditorComposing,
    });

  // info 紧凑模式测量输入变化检测
  const compactMeasurementInputsRef = useRef({
    draftTokens,
    fontSize,
    renderCompactControls,
    sendAccessory,
    text,
    tokens,
  });

  useEffect(() => {
    const previousInputs = compactMeasurementInputsRef.current;
    const inputsChanged =
      previousInputs.draftTokens !== draftTokens ||
      previousInputs.fontSize !== fontSize ||
      previousInputs.renderCompactControls !== renderCompactControls ||
      previousInputs.sendAccessory !== sendAccessory ||
      previousInputs.text !== text ||
      previousInputs.tokens !== tokens;

    compactMeasurementInputsRef.current = {
      draftTokens,
      fontSize,
      renderCompactControls,
      sendAccessory,
      text,
      tokens,
    };
    if (inputsChanged) requestCompactMeasurement();
  }, [
    draftTokens,
    fontSize,
    renderCompactControls,
    requestCompactMeasurement,
    sendAccessory,
    text,
    tokens,
  ]);

  // info 展开/折叠引用
  const toggleEditorExpandedRef = useRef(toggleEditorExpanded);
  useLayoutEffect(() => {
    toggleEditorExpandedRef.current = toggleEditorExpanded;
  }, [toggleEditorExpanded]);

  // info 文本变更（来自工具调用）
  const handleTextChangeFromTool = useCallback(
    (updater: string | ((prev: string) => string)) => {
      const currentText = editorRef.current
        ? serializeComposerDocument(editorRef.current).text
        : textRef.current;
      const nextText =
        typeof updater === 'function' ? updater(currentText) : updater;
      applyComposerText(nextText);
    },
    [applyComposerText],
  );

  // info 移除 Token
  const removeToken = useCallback((tokenId: string) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    removeComposerTokens(editor, (token) => token.id === tokenId);
    editor.commands.focus();
  }, []);

  // info 插入 Token
  const insertToken = useCallback((token: ComposerDraftToken) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;

    insertComposerTokenAtCursor(editor, token);
  }, []);

  // info 在光标处插入纯文本
  const insertText = useCallback((text: string) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || !text) return;
    editor.chain().focus().insertContent(text).run();
  }, []);

  // info 获取草稿
  const getDraft = useCallback((): ComposerSerializedDraft => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed)
      return { text: textRef.current, tokens: [] };

    return serializeComposerDocument(editor);
  }, []);

  // info 替换草稿
  const replaceDraft = useCallback((draft: ComposerSerializedDraft) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;

    textRef.current = draft.text;
    pendingLocalTextEchoRef.current = null;
    editor.commands.setContent(
      createComposerDocumentContent(draft.text, draft),
      {
        emitUpdate: false,
      },
    );
    trackedTokenSignatureRef.current = getTrackedTokenSignature(draft.tokens);
  }, []);

  // info 暴露动作
  useEffect(() => {
    onActionsChange?.({
      focus: focusEditor,
      onTextChange: handleTextChangeFromTool,
      replaceDraft,
      toggleExpanded: toggleEditorExpanded,
      removeToken,
      insertToken,
      insertText,
      getDraft,
    });
  }, [
    focusEditor,
    getDraft,
    handleTextChangeFromTool,
    insertText,
    insertToken,
    onActionsChange,
    removeToken,
    replaceDraft,
    toggleEditorExpanded,
  ]);

  // info 可选 QuickPanel 上下文（无 Provider 时为空，如 AgentChatContent 场景）
  const optionalQuickPanel = useOptionalQuickPanel();

  // info 将 suggestion 源桥接到 QuickPanel
  // info 触发时打开 QuickPanel，退出时关闭，键盘事件交给面板处理
  // info 用 ref 追踪当前已打开面板的符号，避免 React state 同步窗口内重复 open（导致 generation 失配）
  const suggestionPanelSymbolRef = useRef<string | null>(null);

  const bridgedSuggestionSources = useMemo(() => {
    if (!suggestionSources?.length) return [];
    return suggestionSources.map((source) => ({
      ...source,
      onActiveChange: (options: SuggestionActiveChangeOptions) => {
        const panel = optionalQuickPanel;
        if (!panel) return;
        const list = options.items.map((item) =>
          toQuickPanelListItem(item, options.command),
        );
        // info 建议面板标题：根据触发字符区分（/ 命令与技能、@ 引用、# 知识库、$ 项目）
        const panelTitle =
          source.char === '/'
            ? '命令与技能'
            : source.char === '#'
              ? '知识库'
              : source.char === '@'
                ? '引用'
                : source.char === '$'
                  ? '项目'
                  : undefined;
        if (
          panel.isVisible &&
          suggestionPanelSymbolRef.current === source.char
        ) {
          panel.updateList(list);
        } else {
          suggestionPanelSymbolRef.current = source.char;
          panel.open({
            symbol: source.char,
            title: panelTitle,
            list,
            manageListExternally: true,
            triggerInfo: { type: 'input' },
            defaultIndex: 0,
          });
        }
      },
      onExit: (_options: SuggestionActiveChangeOptions) => {
        suggestionPanelSymbolRef.current = null;
        optionalQuickPanel?.close();
      },
      onKeyDown: (props: SuggestionKeyDownProps) =>
        optionalQuickPanel?.dispatchKeyDown(props.event) ?? false,
    }));
  }, [optionalQuickPanel, suggestionSources]);

  // info 编辑器扩展
  const editorExtensions = useMemo(
    () =>
      createComposerEditorPreset({
        placeholder,
        suggestionSources: bridgedSuggestionSources,
      }),
    [bridgedSuggestionSources, placeholder],
  );

  // info 编辑器 Props
  const memoizedEditorProps = useMemo(
    () => ({
      attributes: {
        class: cn(
          'composer-tiptap after:hidden! box-border block w-full overflow-auto whitespace-pre-wrap break-words rounded-none text-foreground outline-none transition-none!',
          hasCustomHeight
            ? COMPOSER_EDITOR_EXPANDED_MAX_HEIGHT_CLASS
            : COMPOSER_EDITOR_COLLAPSED_MAX_HEIGHT_CLASS,
          hasCustomHeight && 'h-full',
        ),
        style: editorElementStyle,
      },
      handleKeyDown: (view: EditorView, event: KeyboardEvent) => {
        // info QuickPanel 面板可见时优先交给面板消费键盘事件（Enter/Tab/方向键等选择逻辑）
        // info 必须置于发送逻辑之前：ProseMirror view 级 handleKeyDown 优先于 suggestion 插件执行
        if (optionalQuickPanel?.isVisible) {
          const handledByPanel = optionalQuickPanel.dispatchKeyDown(event);
          if (handledByPanel) return true;
        }

        const isEnterPressed =
          (event.key === 'Enter' || event.key === 'NumpadEnter') &&
          !event.isComposing;

        // info 输入历史导航
        if (
          (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          shouldHandleInputHistoryNavigation({
            ...getComposerSelectionState(
              view,
              event.key,
              isInputHistoryActiveRef.current,
            ),
            isComposing: event.isComposing,
            isQuickPanelVisible: false,
            key: event.key,
            text: textRef.current,
          })
        ) {
          const direction: InputHistoryDirection =
            event.key === 'ArrowUp' ? 'up' : 'down';
          const handled =
            onInputHistoryNavigateRef.current?.(direction) ?? false;
          if (handled) {
            event.preventDefault();
            event.stopPropagation();
            return true;
          }
        }

        // info Escape 折叠
        if (event.key === 'Escape' && isExpandedRef.current) {
          event.stopPropagation();
          toggleEditorExpandedRef.current(false);
          return true;
        }

        // info Tab 切换提示变量 Token
        if (event.key === 'Tab' && !event.isComposing) {
          const targetToken = editorRef.current
            ? selectPromptVariableToken(
                editorRef.current,
                event.shiftKey ? -1 : 1,
              )
            : null;

          if (targetToken) {
            event.preventDefault();
            event.stopPropagation();
            promptVariableEditRef.current = {
              tokenId: targetToken.id,
              started: false,
            };
            return true;
          }
        }

        // info 发送快捷键
        if (isEnterPressed && isComposerSendKeyPressed(event, 'Enter')) {
          event.preventDefault();
          if (event.repeat) return true;

          if (!sendDisabledRef.current && editorRef.current) {
            const draft = serializeComposerDocument(editorRef.current);
            void Promise.resolve(onSendDraftRef.current(draft)).finally(() => {
              focusEditor();
            });
          } else {
            showBlockedSendReason();
          }
          return true;
        }

        // info Shift+Enter 换行
        if (isEnterPressed && event.shiftKey) {
          return false;
        }

        // info Backspace 删除最后一个文件
        if (
          event.key === 'Backspace' &&
          textRef.current.trim().length === 0 &&
          filesCountRef.current > 0 &&
          (!editorRef.current ||
            !hasComposerTokenBeforeSelection(editorRef.current))
        ) {
          setFilesRef.current((prev) => prev.slice(0, -1));
          event.preventDefault();
          return true;
        }

        return false;
      },
      handleTextInput: (
        view: EditorView,
        from: number,
        to: number,
        insertedText: string,
      ) => {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return false;
        const selectedPromptVariable = getSelectedPromptVariableToken(editor);
        if (!selectedPromptVariable) {
          return false;
        }

        const editState = promptVariableEditRef.current;
        const shouldAppend =
          editState?.tokenId === selectedPromptVariable.token.id &&
          editState.started;
        const baseText = shouldAppend
          ? (selectedPromptVariable.token.promptText ?? '')
          : '';
        const nextPromptText = `${baseText}${insertedText}`;
        if (!nextPromptText) return true;
        updateSelectedPromptVariableToken(editor, nextPromptText);
        promptVariableEditRef.current = {
          tokenId: selectedPromptVariable.token.id,
          started: true,
        };
        return true;
      },
      handleDOMEvents: {
        compositionstart: () => {
          const editor = editorRef.current;
          if (!editor || editor.isDestroyed) return false;
          const selectedPromptVariable = getSelectedPromptVariableToken(editor);
          if (!selectedPromptVariable) return false;

          promptVariableCompositionRef.current = {
            tokenId: selectedPromptVariable.token.id,
            text: '',
          };
          promptVariableEditRef.current = {
            tokenId: selectedPromptVariable.token.id,
            started: false,
          };
          return false;
        },
        compositionend: (_view: EditorView, event: Event) => {
          const editor = editorRef.current;
          const composingToken = promptVariableCompositionRef.current;
          promptVariableCompositionRef.current = null;

          if (!editor || editor.isDestroyed || !composingToken) return false;
          const selectedPromptVariable = getSelectedPromptVariableToken(editor);
          if (selectedPromptVariable?.token.id !== composingToken.tokenId)
            return false;

          const data =
            'data' in event &&
            typeof (event as CompositionEvent).data === 'string'
              ? (event as CompositionEvent).data
              : '';
          const nextValue = data || composingToken.text;
          if (!nextValue) return true;

          updateSelectedPromptVariableToken(editor, nextValue);
          promptVariableEditRef.current = {
            tokenId: selectedPromptVariable.token.id,
            started: true,
          };
          return true;
        },
      },
      // info 智能粘贴：文件 → 附件列表；长文本 → 后端保存；剪贴板图片 → 后端保存
      handlePaste: (_view: EditorView, event: ClipboardEvent) => {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return false;
        return handlePaste(editor, event, {
          onFilePaste: (file) => handleAddFile(file),
          onLongTextPaste: (text) => {
            handleLongTextPaste(text);
          },
          onClipboardImagePaste: (blob) => {
            handleClipboardImagePaste(blob);
          },
          onUnsupportedFile: (fileName) => handleUnsupportedFile(fileName),
        });
      },
      // info 文件拖放：解析路径生成附件
      handleDrop: (_view: EditorView, event: DragEvent) => {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return false;
        const files = event.dataTransfer?.files;
        if (files && files.length > 0) {
          event.preventDefault();
          return handleDragDrop(editor, Array.from(files), {
            onFileDrop: (file) => handleAddFile(file),
            onUnsupportedFile: (file) => handleUnsupportedFile(file.name),
          });
        }
        return false;
      },
    }),
    [
      editorElementStyle,
      hasCustomHeight,
      showBlockedSendReason,
      focusEditor,
      handleAddFile,
      handleLongTextPaste,
      handleClipboardImagePaste,
      handleUnsupportedFile,
      optionalQuickPanel,
    ],
  );

  // info 提示变量编辑引用
  const promptVariableEditRef = useRef<{
    tokenId: string;
    started: boolean;
  } | null>(null);
  const promptVariableCompositionRef = useRef<{
    tokenId: string;
    text: string;
  } | null>(null);

  // info 创建编辑器实例
  const editor = useEditor({
    extensions: editorExtensions,
    content: createComposerDocumentContent(text, {
      text,
      tokens: draftTokens ? [...draftTokens] : [],
    }),
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: memoizedEditorProps.attributes.class,
        style: memoizedEditorProps.attributes.style as string,
        spellcheck: enableSpellCheck ? 'true' : 'false',
      },
      handleKeyDown: memoizedEditorProps.handleKeyDown,
      handleTextInput: memoizedEditorProps.handleTextInput,
      handleDOMEvents: memoizedEditorProps.handleDOMEvents,
      handlePaste: memoizedEditorProps.handlePaste,
      handleDrop: memoizedEditorProps.handleDrop,
    },
    onUpdate: ({ editor: updatedEditor }) => {
      requestCompactMeasurement();
      if (tokenizePromptVariablesInEditor(updatedEditor)) return;

      const draft = serializeComposerDocument(updatedEditor);
      const nextText = draft.text;
      textRef.current = nextText;
      pendingLocalTextEchoRef.current = nextText;
      // info 标记本次 text 更新源自本地输入（同步 effect 据此跳过 setContent）
      isLocalEchoRenderRef.current = true;
      onTextChange(nextText);

      const nextTrackedTokenSignature = getTrackedTokenSignature(draft.tokens);
      if (!isSyncingTokensRef.current) {
        if (nextTrackedTokenSignature !== trackedTokenSignatureRef.current) {
          trackedTokenSignatureRef.current = nextTrackedTokenSignature;
          onTokensChange(draft.tokens);
        }
      } else {
        trackedTokenSignatureRef.current = nextTrackedTokenSignature;
      }
    },
    onCreate: () => {
      setTimeoutTimer(
        'composerSurfaceFocus',
        () => {
          const createdEditor = editorRef.current;
          if (!createdEditor || createdEditor.isDestroyed) return;
          createdEditor.commands.focus('end');
        },
        0,
      );
    },
  });

  // info 同步 editor 引用
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // info 同步外部文本到编辑器
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // info 本地输入回显：本次渲染的 text 来自用户输入，编辑器内容已最新，跳过 setContent
    // info （setContent 会重建文档重置光标，连续/快速输入时每个字符插到文档起点 → 文本倒序）
    if (isLocalEchoRenderRef.current) {
      isLocalEchoRenderRef.current = false;
      return;
    }
    const currentText = serializeComposerDocument(editor).text;
    if (currentText === text) {
      pendingLocalTextEchoRef.current = null;
      return;
    }
    if (pendingLocalTextEchoRef.current === text) {
      pendingLocalTextEchoRef.current = null;
      return;
    }
    pendingLocalTextEchoRef.current = null;
    editor.commands.setContent(
      createComposerDocumentContent(text, {
        text,
        tokens: draftTokens ? [...draftTokens] : [],
      }),
      { emitUpdate: false },
    );
  }, [draftTokens, editor, text]);

  // info 编辑高亮时聚焦
  useEffect(() => {
    if (editingHighlightKey === undefined) return;
    focusEditor();
  }, [editingHighlightKey, focusEditor]);

  // info 同步 Token
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const draft = serializeComposerDocument(editor);
    const desiredTokenIds = getTokenIds(tokens);
    isSyncingTokensRef.current = true;

    try {
      for (const token of tokens) {
        addMissingToken(editor, token, draft.tokens);
      }

      removeComposerTokens(
        editor,
        (token) =>
          managedTokenKindSet.has(token.kind) && !desiredTokenIds.has(token.id),
      );
    } finally {
      isSyncingTokensRef.current = false;
    }

    trackedTokenSignatureRef.current = getTrackedTokenSignature(
      serializeComposerDocument(editor).tokens,
    );
  }, [editor, managedTokenKindSet, tokens]);

  // info 发送草稿
  const sendDraft = useCallback(() => {
    if (!editor) return;
    if (text.length >= maxLength) {
      console.warn(`输入已超过最大长度 ${maxLength}`);
      return;
    }
    if (sendDisabled) {
      showBlockedSendReason();
      return;
    }
    const draft = serializeComposerDocument(editor);
    void Promise.resolve(onSendDraft(draft)).finally(() => {
      focusEditor();
    });
  }, [
    editor,
    focusEditor,
    maxLength,
    onSendDraft,
    sendDisabled,
    showBlockedSendReason,
    text.length,
  ]);

  // info 展开/折叠按钮点击
  const handleExpandControlClick = useCallback(() => {
    if (hasCustomHeight) {
      restoreDefaultHeight();
      return;
    }

    toggleEditorExpanded();
  }, [hasCustomHeight, restoreDefaultHeight, toggleEditorExpanded]);

  // info 显示暂停按钮
  const showPauseButton = isLoading && sendDisabled;
  const ExpandIcon = hasCustomHeight ? Minimize2 : Maximize2;

  // info 输入适配器（连接编辑器与控件）
  const inputAdapter = useMemo<QuickPanelInputAdapter | undefined>(() => {
    if (!editor) return undefined;
    return {
      getText: () => editor.state.doc.textContent,
      getCursorOffset: () => editor.state.selection.from,
      insertText: (text: string) => editor.chain().insertContent(text).run(),
      deleteTriggerRange: (range: { from: number; to: number }) => {
        editor.chain().deleteRange({ from: range.from, to: range.to }).run();
      },
      focus: () => editor.commands.focus(),
    };
  }, [editor]);

  // info 统一面板控制（launcherId 感知）
  // info 传入 launcherId 时查找并派发对应启动器，否则回退到根面板
  const unifiedPanelControl = useMemo<ComposerSurfaceUnifiedPanelControl>(
    () => ({
      available: quickPanelEnabled,
      open: (options) => {
        const launcherId = options?.launcherId;
        if (launcherId) {
          const launchers = (getToolLaunchers?.() ??
            []) as ComposerToolLauncher[];
          const launcher = launchers.find((entry) => entry.id === launcherId);
          if (launcher) {
            onToolLauncherSelect?.(launcher, {
              source: 'popover',
              inputAdapter,
              searchText: options?.searchText,
            });
            return;
          }
        }
        onQuickPanelOpen?.();
      },
    }),
    [
      getToolLaunchers,
      inputAdapter,
      onQuickPanelOpen,
      onToolLauncherSelect,
      quickPanelEnabled,
    ],
  );

  // info 渲染自定义控件
  const leftControls = renderLeftControls?.(inputAdapter, unifiedPanelControl);
  const belowControls = renderBelowControls?.(inputAdapter);

  // info 发送操作按钮
  const sendAction = showPauseButton ? (
    <Tooltip title={'暂停'} placement="top">
      <button
        data-ui="chat.composer.action.pause"
        type="button"
        style={{
          display: 'flex',
          width: 30,
          height: 30,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '50%',
          color: 'var(--error)',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
        }}
        aria-label={'暂停'}
        onClick={() => void onPause()}
      >
        <CirclePause size={20} />
      </button>
    </Tooltip>
  ) : (
    <SendButton
      type="button"
      disabled={sendDisabled || text.length >= maxLength}
      onClick={() => {
        if (sendDisabled || text.length >= maxLength) {
          showBlockedSendReason();
          return;
        }
        sendDraft();
      }}
    >
      <ArrowUp size={20} />
    </SendButton>
  );

  // info 编辑模式头部
  const editingModeHeader = editingState ? (
    <div
      role="status"
      aria-live="polite"
      aria-label={'正在编辑已发送消息'}
      data-composer-editing-header=""
      style={{
        display: 'flex',
        height: 36,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: '0.5px solid var(--border-color, rgba(0,0,0,0.06))',
        background: 'transparent',
        padding: '0 12px',
        color: 'var(--text-secondary, rgba(0,0,0,0.45))',
        fontSize: 12,
      }}
    >
      <div
        style={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: 6 }}
      >
        <Pencil aria-hidden="true" data-composer-editing-icon="" size={14} />
        <span
          style={{
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: 500,
          }}
        >
          {'编辑中'}
        </span>
      </div>
      <div
        style={{ display: 'flex', flexShrink: 0, alignItems: 'center', gap: 4 }}
      >
        {editingState.onLocate ? (
          <Tooltip title={'定位原消息'}>
            <Button
              type="text"
              size="small"
              onClick={editingState.onLocate}
              style={{ borderRadius: '50%', color: 'var(--text-secondary)' }}
              aria-label={'定位原消息'}
            >
              定位
            </Button>
          </Tooltip>
        ) : null}
        <Tooltip title={'取消编辑'}>
          <Button
            type="text"
            size="small"
            onClick={editingState.onCancel}
            style={{ borderRadius: '50%', color: 'var(--text-secondary)' }}
            aria-label={'取消编辑'}
          >
            <X size={14} />
          </Button>
        </Tooltip>
      </div>
    </div>
  ) : null;

  // info 紧凑模式控件
  const compactControls = renderCompactControls?.();

  // info 输入栏元素
  const inputbarElement = (
    <div
      id="inputbar"
      data-ui="chat.composer"
      data-composer-inputbar=""
      data-composer-presentation={isCompact ? 'compact' : 'regular'}
      style={{
        borderRadius: 20,
        border: isEditingBorderHighlighted
          ? '2px solid var(--primary, #1677ff)'
          : '0.5px solid var(--border-color, rgba(0,0,0,0.08))',
        boxShadow: isEditingBorderHighlighted
          ? '0 0 0 2px var(--primary-shadow, rgba(22,119,255,0.2))'
          : '0 1px 3px var(--shadow-color, rgba(0,0,0,0.04))',
        transition: 'all 200ms ease-in-out',
        paddingTop: isCompact || editingState ? 0 : 8,
        marginBottom: 12,
        backgroundColor: 'var(--card, #fff)',
        position: 'relative',
      }}
    >
      {/* info QuickPanel 建议面板（/ @ # $ 触发，悬浮于输入栏上方） */}
      {optionalQuickPanel ? (
        <QuickPanelView inputAdapter={inputAdapter} />
      ) : null}
      {/* info 非紧凑模式：拖拽调整手柄 + 展开/折叠按钮 */}
      {!isCompact ? (
        <>
          <div
            data-composer-resize-handle=""
            data-resizing={isEditorResizing || undefined}
            role="separator"
            aria-orientation="horizontal"
            aria-valuemin={editorMinHeight}
            aria-valuemax={editorMaxHeight}
            aria-valuenow={resizeHandleValue}
            aria-label={'调整输入框高度'}
            tabIndex={0}
            onMouseDown={startEditorResize}
            onKeyDown={handleResizeKeyDown}
            style={{
              position: 'absolute',
              top: 0,
              right: 16,
              left: 16,
              zIndex: 3,
              height: 8,
              cursor: 'row-resize',
              outline: 'none',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                left: 0,
                height: 2,
                borderRadius: '50%',
                backgroundColor: 'var(--primary-shadow)',
                opacity: 0,
                transition: 'opacity 150ms',
              }}
            />
          </div>
          {!editingState ? (
            <div
              data-composer-expand-corner=""
              style={{
                position: 'absolute',
                top: 1,
                right: 1,
                zIndex: 4,
                width: 32,
                height: 32,
              }}
            >
              <Button
                type="text"
                size="small"
                onClick={handleExpandControlClick}
                aria-pressed={hasCustomHeight}
                aria-label={hasCustomHeight ? '还原' : '展开'}
                style={{
                  position: 'absolute',
                  top: 4,
                  right: 4,
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  padding: 0,
                  opacity: 0,
                  transition: 'opacity 200ms',
                  color: 'var(--text-secondary)',
                }}
              >
                <ExpandIcon size={12} />
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {/* info 编辑模式头部 */}
      {editingModeHeader}

      {/* info 编辑器内容区 */}
      <div
        data-composer-compact-row={isCompact ? '' : undefined}
        style={
          isCompact
            ? {
                display: 'grid',
                gridTemplateColumns: 'auto minmax(0,1fr) auto',
                alignItems: 'center',
                gap: 4,
                padding: '4px 8px',
              }
            : {}
        }
      >
        {/* info 紧凑模式：工具菜单占位 */}
        {isCompact ? (
          <div
            style={{ display: 'flex', width: 30, height: 30, flexShrink: 0 }}
          />
        ) : null}

        {/* info 编辑器框架 */}
        <div
          ref={frameRef}
          data-ui="part:composer-input"
          data-composer-editor-frame=""
          style={{
            minWidth: 0,
            flex: 1,
            overflow: 'hidden',
            transition: 'height 260ms ease-out',
            marginTop: editingState ? 8 : 0,
            ...(isCompact ? compactFrameStyle : frameStyle),
          }}
          onTransitionEnd={handleTransitionEnd}
        >
          <EditorContent
            editor={editor}
            style={isCompact ? compactEditorContentStyle : editorContentStyle}
            onFocus={() => {
              onFocus?.();
            }}
          />
        </div>

        {/* info 紧凑模式：控件 + 发送 */}
        {isCompact ? (
          <div
            data-ui="part:composer-actions"
            style={{
              display: 'flex',
              flexShrink: 0,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {compactControls}
            {sendAccessory}
            {sendAction}
          </div>
        ) : null}
      </div>

      {/* info 非紧凑模式：底部工具栏 */}
      {!isCompact ? (
        <div
          data-ui="part:composer-actions"
          data-composer-toolbar=""
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            height: 40,
            flexShrink: 0,
            flexDirection: 'row',
            justifyContent: 'space-between',
            gap: 16,
            padding: '0 8px 5px 8px',
          }}
        >
          <div
            style={{
              display: 'flex',
              minWidth: 0,
              flex: 1,
              alignItems: 'center',
              overflow: 'hidden',
            }}
          >
            {leftControls}
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {sendAccessory}
            {/* info 字符计数（超出 maxLength 时高亮红色提示） */}
            <span
              data-ui="chat.composer.char-count"
              style={{
                fontSize: 12,
                lineHeight: 1,
                whiteSpace: 'nowrap',
                color:
                  text.length >= maxLength
                    ? 'var(--error)'
                    : 'var(--text-tertiary)',
              }}
              title={
                text.length >= maxLength
                  ? `已达到最大长度 ${maxLength}`
                  : undefined
              }
            >
              {text.length} / {maxLength}
            </span>
            {sendAction}
          </div>
        </div>
      ) : null}
      {/* info 下方额外控件区域 */}
      {!isCompact && belowControls ? (
        <div
          data-composer-below-controls=""
          style={{
            padding: '0 8px 8px 8px',
          }}
        >
          {belowControls}
        </div>
      ) : null}
    </div>
  );

  return (
    <div style={{ width: '100%', pointerEvents: 'auto' }}>
      <div style={{ width: '100%' }}>
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            flexDirection: 'column',
            paddingTop: 0,
          }}
        >
          {queueContent}
          {inputbarElement}
        </div>
      </div>
    </div>
  );
};

export default ComposerSurface;
