// info Inputbar — 基于 tiptap EditorContent + useComposerEditor 的输入栏组件
// info 替代原 @ant-design/x Sender + Suggestion + Attachments(Sender.Header) 方案
// @deprecated 请使用 ChatHomeComposer 替代。Inputbar 保留仅用于兼容旧 consumers。
import {
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type JSX,
} from 'react';
import type { ReactNode } from 'react';
import { Attachments } from '@ant-design/x';
import type { AttachmentsProps } from '@ant-design/x';
import { buildKnowledgeItemsFromOptions } from './composer/quickPanel/knowledgeBaseSource';
import { QuickPanelProvider } from './composer/quickPanel/QuickPanelProvider';
import { QuickPanelView } from './composer/quickPanel/QuickPanelView';
import { useQuickPanel } from './composer/quickPanel/useQuickPanel';
import {
  getComposerCursorTextOffset,
  getComposerInputText,
  getComposerSuggestionTriggerContext,
  hasComposerQuickPanelTriggerBoundary,
} from './composer/quickPanel/bridge';
import type {
  QuickPanelInputAdapter,
  QuickPanelListItem,
} from './composer/quickPanel/types';
import type { QuickPanelItem } from './composer/quickPanel/suggestionItem';
import {
  BulbOutlined,
  CloseOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  FolderOpenOutlined,
  PaperClipOutlined,
  SearchOutlined,
  CodeOutlined,
  SendOutlined,
} from '@ant-design/icons';
import {
  Badge,
  Button,
  Divider,
  Dropdown,
  Flex,
  message,
  Popover,
  Select,
  Tag,
  type GetProp,
  type GetRef,
} from 'antd';
import type { MenuProps } from 'antd';
import styled, { css } from 'styled-components';
import { EditorContent } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { useComposerEditor } from './composer/useComposerEditor';
import type { ComposerSerializedDraft } from './composer/types';
import { handlePaste } from './composer/paste/pasteHandler';
import { handleDragDrop } from './composer/drag/dragHandler';
import { ComposerToolProvider } from './composer/toolRuntime/ComposerToolRuntimeProvider';
import type {
  ComposerAttachment,
  KnowledgeBase,
} from './composer/toolRuntime/ComposerToolRuntimeProvider';
import { v4 as uuidv4 } from 'uuid';
import { axiosInstance } from '../../../../../../setupAxios';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
import McpConnectionBadge from './McpConnectionBadge';
import { FileSupportTags } from './FileSupportTags';
import { ModelSelector } from './ModelSelector';
import { useOcrPreprocess } from './useOcrPreprocess';
import { ClaudePermissionModeSelector } from './composer/components/ClaudePermissionModeSelector';
import { useFeatureAgentConfig } from '../../../../../hooks/useFeatureAgentConfig';

// info Attachments 实例引用类型
type AttachmentsRef = GetRef<typeof Attachments>;

// info 附件文件列表项类型
type AttachmentsFileItem = GetProp<AttachmentsProps, 'items'>[number];

// info 预构建的模型菜单项（带 provider 图标），优先于 models 使用
export type PrebuiltModelMenuItem = {
  key: string;
  label: ReactNode;
  /** 图片 src 或 React 图标节点 */
  icon?: ReactNode;
  /** provider 标识，用于动态获取图标 */
  providerId?: string;
};

// info 快捷操作按钮配置
export interface QuickAction {
  // info 按钮唯一标识
  key: string;
  // info 按钮文字
  label: string;
  // info 按钮图标
  icon?: ReactNode;
  // info 点击回调
  onClick: () => void;
}

// info Inputbar 主组件 Props
export interface InputbarProps {
  // info 话题 ID
  topicId: string;
  // info 提交负载回调（文本 + tokens + 附件 + 能力标记）
  onSubmit: (payload: SendMessagePayload) => void;
  // info 停止生成回调
  onStop: () => void;
  // info 是否正在生成中
  isGenerating: boolean;
  // info 是否禁用输入
  disabled?: boolean;
  // info 输入框占位文本
  placeholder?: string;
  // info 可用模型列表
  models?: ModelInfo[];
  // info 当前选中模型 ID
  selectedModelId?: string;
  // info 模型变更回调
  onModelChange?: (modelId: string) => void;
  // info 当前模型是否支持 reasoning（控制推理按钮可见性）
  isReasoningModel?: boolean;
  // info [已废弃] 附件按钮现已对所有模型显示；模型视觉能力改由后端按账户「多模态」开关（enableVision）决定发送方式。字段保留以兼容旧调用方
  isVisionModel?: boolean;
  // info 快捷操作按钮列表（浮动在输入框上方）
  quickActions?: QuickAction[];
  // info 额外 footer 内容（渲染在输入栏底部，接收 actionNode 参数）
  extraFooter?: (actionNode: ReactNode) => ReactNode;
  // info 输入框上方内容（审批栏、提问卡片等）
  aboveSender?: ReactNode;
  // info footer 前缀内容（渲染在模型选择器旁边）
  senderPrefix?: ReactNode;
  // info 预构建模型菜单项（带 provider 图标），优先于 models 使用
  menuItems?: NonNullable<MenuProps['items']>;
  // info 是否启用 OCR 预处理（发送图片前自动提取文字）
  enableOcr?: boolean;
  // info 选中的知识库 ID 列表
  knowledgeBaseIds?: number[];
  // info 知识库选项列表（用于知识库选择器展示）
  knowledgeBaseOptions?: Array<{ id: number; name: string }>;
  // info 知识库选中变化回调
  onKnowledgeBaseIdsChange?: (ids: number[]) => void;
  // info 是否显示运行时模式切换按钮（Edge 已有独立 permissionMode 系统）
  showPermissionModeToggle?: boolean;
  // info P1: Plan 模式专用 — 计划模型 ID
  planModelId?: string;
  // info P1: Plan 模式专用 — 小模型 ID
  smallModelId?: string;
  // info P1: 计划模型变更回调
  onPlanModelChange?: (modelId: string) => void;
  // info P1: 小模型变更回调
  onSmallModelChange?: (modelId: string) => void;
  // info Feature 类型（用于 @ 面板实体引用查询，如 'edge' 'terminal' 等）
  featureType?: string;
}

// info 最大输入长度
const MAX_LENGTH = 2000;

// info bg-card / rounded-[20px] / border-[0.5px] border-border / shadow
const BarContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  flex-shrink: 0;
  background: var(--card);
  border: 0.5px solid var(--border-color);
  border-radius: 20px;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.05);
  margin: 0 12px 12px;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;

  &:focus-within {
    border-color: var(--primary);
    box-shadow: 0 0 0 1px var(--primary);
  }
`;

// info 字符计数
const CharCount = styled.span<{ $isOverLimit: boolean }>`
  font-size: 12px;
  color: ${(props) => (props.$isOverLimit ? 'var(--error)' : 'var(--text-secondary)')};
  line-height: 1;
  white-space: nowrap;
`;

// info 上传文件标题文字（主色背景上的前景白色文字）
const UploadTitle = styled.span`
  color: var(--text-on-primary);
`;

// info 附件面板容器
const AttachmentsPanel = styled.div`
  border: 0.5px solid var(--border-color, #e5e7eb);
  border-radius: 12px;
  overflow: hidden;
  margin-bottom: 4px;
`;

// info 附件面板标题栏
const AttachmentsHeader = styled.div`
  padding: 8px 12px 0;
`;

// info 编辑器区域容器（position: relative 用于建议面板定位）
const EditorArea = styled.div`
  position: relative;
`;

// info tiptap 编辑器包裹容器
const EditorWrapper = styled.div`
  padding: 2px 4px;
  min-height: 36px;
  max-height: 200px;
  overflow-y: auto;

  .composer-editor .ProseMirror {
    min-height: 24px;
    outline: none;
    padding: 4px 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--text-primary);
    caret-color: var(--primary);

    p {
      margin: 0;
    }

    p.is-editor-empty:first-child::before {
      content: attr(data-placeholder);
      color: var(--text-tertiary, rgba(0, 0, 0, 0.25));
      pointer-events: none;
      float: left;
      height: 0;
    }
  }
`;

// info 底部操作栏
const ComposerFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px 0;
`;

// info 圆形主色填充发送按钮
const SendButtonStyled = styled.button<{ $loading?: boolean }>`
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: var(--primary, #1677ff);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    transform 0.15s,
    opacity 0.15s;

  &:hover {
    opacity: 0.85;
  }
  &:active {
    transform: scale(0.95);
  }
  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }
  ${({ $loading }) =>
    $loading &&
    css`
      animation: spin 1s linear infinite;
    `}
`;

// info 将 File 对象读取为 base64 data URL
function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`读取文件失败: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

// info 将 UploadFile 列表转换为 FileUIPart 数组
// info 优先取本地真实路径（模型/工具按路径读取，省去 base64 传输）；无路径（如剪贴板粘贴）回退 base64
async function convertToFileUIParts(
  files: AttachmentsFileItem[],
): Promise<FileUIPart[]> {
  const parts: FileUIPart[] = [];
  for (const f of files) {
    // info 处理 FileSelect 选择的文件（通过 _filePath 自定义属性存储路径）
    const itemWithPath = f as unknown as {
      _filePath?: string;
      originFileObj?: File;
    };
    if (itemWithPath._filePath) {
      const fileName =
        itemWithPath._filePath.split(/[/\\]/).pop() || '未知文件';
      // info 通过 FileGet 端点可获取文件大小，但 submit 时未缓存，此处使用前端已知的 size
      parts.push({
        name: fileName,
        type: 'application/octet-stream',
        path: itemWithPath._filePath,
        size: typeof f.size === 'number' ? f.size : 0,
        uid: f.uid || `file-select-${Date.now()}`,
      });
      continue;
    }

    const originFile = itemWithPath.originFileObj;
    if (!originFile) continue;

    const common: Pick<FileUIPart, 'name' | 'type' | 'size' | 'uid'> = {
      name: originFile.name,
      type: originFile.type || 'application/octet-stream',
      size: originFile.size,
      uid: f.uid || `${originFile.name}-${Date.now()}`,
    };

    // info 优先取本地真实路径（供视觉/处理工具按路径读取）
    const filePath = window.electron?.utils?.onQueryFilePath(originFile) || '';
    if (filePath) {
      parts.push({ ...common, path: filePath });
      continue;
    }

    // info 无本地路径（如剪贴板粘贴图片）：回退 base64 data URL
    const data = await readFileAsDataURL(originFile);
    parts.push({ ...common, data });
  }
  return parts;
}

// info 将 QuickPanelItem（suggestion 源）转换为 QuickPanelListItem（完整版面板项）
// info 保留 label/description/icon/disabled，action 调用源 command 回调
function mapSuggestionItemToListItem(
  item: QuickPanelItem,
  options: {
    command: (item: QuickPanelItem) => void;
  },
): QuickPanelListItem {
  return {
    id: item.id,
    label: item.label,
    description: item.description,
    icon: item.icon,
    disabled: item.disabled,
    action: () => options.command(item),
  };
}

// info 输入栏主组件（外层：包裹 QuickPanelProvider，使内层可使用 useQuickPanel）
export function Inputbar(props: InputbarProps): JSX.Element {
  return (
    <QuickPanelProvider>
      <InputbarInner {...props} />
    </QuickPanelProvider>
  );
}

// info 输入栏内层组件（实际逻辑，必须在 QuickPanelProvider 内使用）
function InputbarInner(props: InputbarProps): JSX.Element {
  const {
    topicId,
    onSubmit,
    isGenerating,
    disabled = false,
    placeholder = '输入消息…（/ 触发快捷指令）',
    models,
    selectedModelId,
    onModelChange,
    isReasoningModel = false,
    quickActions,
    extraFooter,
    aboveSender,
    senderPrefix,
    menuItems,
    enableOcr = false,
    knowledgeBaseIds = [],
    knowledgeBaseOptions = [],
    onKnowledgeBaseIdsChange,
    showPermissionModeToggle = true,
    planModelId,
    smallModelId,
    onPlanModelChange,
    onSmallModelChange,
    featureType = 'edge',
  } = props;

  // info 编辑器序列化文本（用于字符计数和发送按钮禁用判断）
  const [draftText, setDraftText] = useState('');

  // info Web 搜索开关状态
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);

  // info 推理/思考开关状态
  const [thinkingEnabled, setThinkingEnabled] = useState(false);

  // info 知识库选择器弹窗展开状态
  const [kbSelectorOpen, setKbSelectorOpen] = useState(false);

  // info 附件面板展开状态
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);

  // info 模型选择器下拉框展开状态（用于 / 面板「切换模型」命令）
  const [modelSelectorOpen, setModelSelectorOpen] = useState(false);

  // info 附件文件列表
  const [files, setFiles] = useState<GetProp<AttachmentsProps, 'items'>>([]);

  // info 映射到 ComposerToolProvider 的附件类型
  const composerAttachments = useMemo<ComposerAttachment[]>(
    () =>
      files.map((f) => ({
        uid: String(f.uid),
        id: String(f.uid),
        name: f.name ?? '',
        size: f.size ?? 0,
        type: f.type ?? '',
      })),
    [files],
  );

  // info 映射到 ComposerToolProvider 的知识库类型
  const composerKnowledgeBases = useMemo<KnowledgeBase[]>(
    () =>
      knowledgeBaseIds
        .map((id) => {
          const option = knowledgeBaseOptions.find((kb) => kb.id === id);
          return option ? { id: String(option.id), name: option.name } : null;
        })
        .filter((kb): kb is KnowledgeBase => kb !== null),
    [knowledgeBaseIds, knowledgeBaseOptions],
  );

  // info 运行时模式
  const [permissionMode, setPermissionMode] = useState<'default' | 'plan'>(
    'default',
  );

  // info Feature Agent 配置（权限子模式等）
  const { config: featureAgentConfig, updateConfig: updateFeatureAgentConfig } =
    useFeatureAgentConfig(featureType);

  // info 完整版 QuickPanel 上下文（必须在 QuickPanelProvider 内使用）
  const quickPanel = useQuickPanel();
  // info 用 ref 同步最新 quickPanel，供 useComposerEditor 回调读取（避免闭包过期）
  const quickPanelRef = useRef(quickPanel);
  quickPanelRef.current = quickPanel;

  // info tiptap 编辑器 hook
  const { editor, getSerializedDraft, clear, subscribeInput } =
    useComposerEditor({
      placeholder,
      onUpdate: (draft: ComposerSerializedDraft) => {
        setDraftText(draft.text);
      },
      onSuggestionActiveChange: (options) => {
        const qp = quickPanelRef.current;
        if (!editor) return;

        // info 计算触发上下文（queryAnchor、cursorOffset、triggerText 等）
        const triggerChar = options.text[0] || '/';
        const { cursorOffset, queryAnchor, textBeforeTrigger, triggerText } =
          getComposerSuggestionTriggerContext(options.editor, {
            range: options.range,
            query: options.query,
            text: options.text,
            triggerChar,
          });

        // info 边界校验：触发字符前必须有空格/换行，且光标紧随触发文本
        if (
          !hasComposerQuickPanelTriggerBoundary(textBeforeTrigger) ||
          cursorOffset !== queryAnchor + triggerText.length
        ) {
          if (qp.isVisible && qp.symbol === triggerChar) {
            qp.close('input_prefix_invalid');
          }
          return;
        }

        // info 将 suggestion 源的 QuickPanelItem 转换为完整版 QuickPanelListItem
        const listItems = options.items.map((item) =>
          mapSuggestionItemToListItem(item, { command: options.command }),
        );

        qp.open({
          list: listItems,
          symbol: triggerChar,
          triggerInfo: {
            type: 'input',
            position: queryAnchor,
            originalText: triggerText,
          },
          queryAnchor,
          trackInputQuery: true,
          manageListExternally: true,
        });
      },
      onSuggestionExit: () => {
        const qp = quickPanelRef.current;
        // info 延迟关闭，避免与 onStart/onUpdate 竞争
        window.setTimeout(() => {
          if (qp.isVisible) {
            qp.close();
          }
        }, 0);
      },
      onSuggestionKeyDown: (props) => {
        return quickPanelRef.current.dispatchKeyDown(props.event);
      },
      featureType,
    });

  // info 输入适配器 — 连接编辑器与 QuickPanelView（trackInputQuery、insertToken 等）
  const inputAdapter = useMemo<QuickPanelInputAdapter | undefined>(() => {
    if (!editor) return undefined;
    return {
      getText: () => getComposerInputText(editor),
      getCursorOffset: () => getComposerCursorTextOffset(editor),
      insertText: (text) => {
        editor.chain().focus().insertContent(text).run();
      },
      insertToken: (token) => {
        // info 插入 ComposerTokenNode（参考 suggestionExtension.handleSuggestionCommand）
        const t = token as QuickPanelItem;
        editor
          .chain()
          .focus()
          .insertContent([
            {
              type: 'composerToken',
              attrs: {
                id: t.id || `${t.kind}-${Date.now()}`,
                kind: t.kind,
                label: t.label,
                icon: t.icon || undefined,
                promptText: t.promptText || t.label,
                payload: t.payload || undefined,
              },
            },
            { type: 'text', text: ' ' },
          ])
          .run();
      },
      deleteTriggerRange: (range) => {
        editor
          .chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .run();
      },
      focus: () => editor.commands.focus(),
      subscribeInput: (listener) => {
        // info 适配 useComposerEditor 的 subscribeInput（无 event 参数）
        const unsubscribe = subscribeInput(() => listener());
        return unsubscribe;
      },
    };
  }, [editor, subscribeInput]);

  // info 当前选中的知识库名称映射（用于标签展示）
  const selectedKbNames = useMemo(() => {
    const nameMap = new Map(knowledgeBaseOptions.map((kb) => [kb.id, kb.name]));
    return knowledgeBaseIds
      .map((id) => nameMap.get(id) || `ID:${id}`)
      .filter(Boolean);
  }, [knowledgeBaseIds, knowledgeBaseOptions]);

  // info 知识库选择器选项列表
  const kbSelectOptions = useMemo(
    () => knowledgeBaseOptions.map((kb) => ({ label: kb.name, value: kb.id })),
    [knowledgeBaseOptions],
  );

  // info 处理知识库选中变化
  const handleKbSelectChange = useCallback(
    (ids: number[]) => {
      onKnowledgeBaseIdsChange?.(ids);
    },
    [onKnowledgeBaseIdsChange],
  );

  // info Attachments 引用（用于粘贴文件时程序化添加）
  const attachmentsRef = useRef<AttachmentsRef>(null);

  // info OCR 预处理
  const { preprocessWithOcr } = useOcrPreprocess();

  // info 输入栏根节点引用
  const barRef = useRef<HTMLDivElement>(null);

  // info 同步知识库列表到 # 建议面板缓存（含 knowledgeBaseId payload）
  useEffect(() => {
    if (!knowledgeBaseOptions || knowledgeBaseOptions.length === 0) return;
    buildKnowledgeItemsFromOptions(knowledgeBaseOptions);
  }, [knowledgeBaseOptions]);

  // info 用 ref 追踪最新的 handleSubmit，避免 tiptap 编辑器 handleKeyDown 闭包过期
  const handleSubmitRef = useRef<() => void>(() => {});

  // info 提交消息：从编辑器获取序列化 draft，组装 SendMessagePayload 并清空状态
  const handleSubmit = useCallback(async () => {
    if (!editor || disabled || isGenerating) return;
    const draft = getSerializedDraft();
    if (!draft || !draft.text.trim()) return;

    // info 将 UploadFile 列表转换为 FileUIPart（base64）
    const fileParts = files.length > 0 ? await convertToFileUIParts(files) : [];

    // info OCR 预处理：对图片附件提取文字
    let ocrText = '';
    if (enableOcr && fileParts.length > 0) {
      try {
        ocrText = await preprocessWithOcr(fileParts);
      } catch {
        // OCR 失败不影响消息发送
      }
    }

    // info 从 tokens 中提取 $ 工作区路径
    const workspaceToken = draft.tokens.find((t) => t.kind === 'workspace');
    const workspacePayload = workspaceToken?.payload as
      { projectLocalPath?: string } | undefined;
    const cwd = workspacePayload?.projectLocalPath;

    // info 组装发送负载，包含 tokens
    const payload: SendMessagePayload = {
      text: ocrText ? `${draft.text}\n\n${ocrText}` : draft.text,
      tokens: draft.tokens,
      files: fileParts.length > 0 ? fileParts : undefined,
      webSearch: webSearchEnabled || undefined,
      thinking: thinkingEnabled || undefined,
      knowledgeBaseIds:
        knowledgeBaseIds.length > 0 ? knowledgeBaseIds : undefined,
      permissionMode,
      ...(cwd ? { cwd } : {}),
      // info P1: Plan 模式多模型参数
      ...(permissionMode === 'plan' && planModelId ? { planModelId } : {}),
      ...(permissionMode === 'plan' && smallModelId ? { smallModelId } : {}),
    };

    onSubmit(payload);
    clear();
    setFiles([]);
    setAttachmentsOpen(false);
  }, [
    editor,
    disabled,
    isGenerating,
    getSerializedDraft,
    files,
    webSearchEnabled,
    thinkingEnabled,
    knowledgeBaseIds,
    onSubmit,
    enableOcr,
    preprocessWithOcr,
    permissionMode,
    planModelId,
    smallModelId,
    clear,
  ]);

  // info 同步 handleSubmit 到 ref（供 tiptap 处理器调用）
  handleSubmitRef.current = handleSubmit;

  // info 配置 tiptap 编辑器键盘和粘贴行为
  useEffect(() => {
    if (!editor) return;

    editor.setOptions({
      editorProps: {
        handleKeyDown: (_, event) => {
          // info Enter 提交（Shift+Enter 换行）
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            handleSubmitRef.current();
            return true;
          }
          // info Ctrl+Backspace 删除前一个 token 节点
          if (event.key === 'Backspace' && (event.ctrlKey || event.metaKey)) {
            // 由 tiptap 默认行为处理（删除前一个单词），返回 false 让 tiptap 处理
            return false;
          }
          return false;
        },
        handlePaste: (_, event) => {
          return handlePaste(editor, event, {
            onFilePaste: (file) => attachmentsRef.current?.upload(file),
            onAttachmentsOpen: () => setAttachmentsOpen(true),
            onLongTextPaste: handleLongTextPaste,
            onClipboardImagePaste: handleClipboardImagePaste,
            onUnsupportedFile: (fileName) => {
              message.warning(`不支持的文件类型: ${fileName}`);
            },
          });
        },
        handleDrop: (_, event) => {
          const files = event.dataTransfer?.files;
          if (files && files.length > 0) {
            event.preventDefault();
            return handleDragDrop(editor, Array.from(files), {
              onFileDrop: handleFileDrop,
              onUnsupportedFile: (fileName) => {
                message.warning(`不支持的文件类型: ${fileName}`);
              },
            });
          }
          return false;
        },
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // info 删除单个附件（供 FileSupportTags 使用）
  const handleRemoveFile = useCallback((uid: string) => {
    setFiles((prev) => prev.filter((f) => String(f.uid) !== uid));
  }, []);

  // info 附件列表变更回调
  const handleAttachmentsChange = useCallback(
    (info: { fileList: GetProp<AttachmentsProps, 'items'> }) => {
      setFiles(info.fileList);
    },
    [],
  );

  // info 长文本粘贴回调 — 调用后端 FileCreateTemp 保存
  const handleLongTextPaste = useCallback((text: string, editor: Editor) => {
    axiosInstance
      .post(NodeIPCServerUrl.FileCreateTemp, {
        content: text,
        extension: '.txt',
      })
      .then((res) => {
        const { filePath, fileName } = res.data;
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'composerToken',
            attrs: {
              id: `file-${uuidv4()}`,
              kind: 'file',
              label: `长文本 (${text.length} 字符)`,
              promptText: `[长文本: ${fileName}]`,
              payload: {
                type: 'long-text',
                filePath,
                textLength: text.length,
              },
            },
          })
          .insertContent(' ')
          .run();
      })
      .catch((err) => console.error('保存长文本失败:', err));
  }, []);

  // info 文件拖放回调 — 调用后端 FileUpload 上传
  const handleFileDrop = useCallback((file: File, editor: Editor) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      axiosInstance
        .post(NodeIPCServerUrl.FileUpload, {
          data: base64,
          originalName: file.name,
        })
        .then((res) => {
          const { filePath, fileName } = res.data;
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'composerToken',
              attrs: {
                id: `file-${uuidv4()}`,
                kind: 'file',
                label: fileName,
                promptText: `[文件: ${fileName}]`,
                payload: {
                  type: 'uploaded-file',
                  filePath,
                  fileSize: file.size,
                },
              },
            })
            .insertContent(' ')
            .run();
        })
        .catch((err) => console.error('上传文件失败:', err));
    };
    reader.readAsDataURL(file);
  }, []);

  // info 文件选择回调 — 调用后端 FileSelect 打开系统对话框，再通过 FileGet 获取元数据
  const handleFileSelect = useCallback(async () => {
    try {
      const res = await axiosInstance.post(NodeIPCServerUrl.FileSelect, {
        multiSelections: true,
        filters: [{ name: '所有支持的文件', extensions: ['*'] }],
        title: '选择文件',
      });
      const { success, filePaths } = res.data;
      if (!success || !filePaths?.length) return;

      // info 对每个文件路径，调用 FileGet 获取元数据，创建附件项
      const newItems: AttachmentsFileItem[] = [];
      for (const filePath of filePaths) {
        const fileName = filePath.split(/[/\\]/).pop() || '未知文件';
        try {
          const metaRes = await axiosInstance.post(NodeIPCServerUrl.FileGet, {
            filePath,
          });
          if (metaRes.data.success) {
            const { name, size } = metaRes.data;
            newItems.push({
              uid: `file-select-${fileName}-${Date.now()}`,
              name: name || fileName,
              status: 'done',
              size: size || 0,
              // 自定义属性存储文件路径，供 submit 时直接使用
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              _filePath: filePath as any,
            } as AttachmentsFileItem);
          }
        } catch {
          // FileGet 失败时仍尝试添加文件（无大小信息）
          newItems.push({
            uid: `file-select-${fileName}-${Date.now()}`,
            name: fileName,
            status: 'done',
            size: 0,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            _filePath: filePath as any,
          } as AttachmentsFileItem);
        }
      }

      if (newItems.length > 0) {
        setFiles((prev) => [...prev, ...newItems]);
        setAttachmentsOpen(true);
      }
    } catch (err) {
      console.error('选择文件失败:', err);
    }
  }, []);

  // info 剪贴板图片（截图）粘贴回调 — 调用后端 FileSavePastedImage 保存
  const handleClipboardImagePaste = useCallback((blob: Blob) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      axiosInstance
        .post(NodeIPCServerUrl.FileSavePastedImage, {
          data: base64,
        })
        .then((res) => {
          const { filePath, fileName } = res.data;
          if (!filePath) return;
          // info 创建 File 对象并添加到 Attachments
          const file = new File([blob], fileName || 'pasted-image.png', {
            type: blob.type || 'image/png',
          });
          attachmentsRef.current?.upload(file);
          setAttachmentsOpen(true);
        })
        .catch((err) => console.error('保存剪贴板图片失败:', err));
    };
    reader.readAsDataURL(blob);
  }, []);

  // info 附件区域（独立 Attachments，展开/收起由 attachmentsOpen 控制）
  const attachmentsArea = attachmentsOpen && (
    <AttachmentsPanel>
      <AttachmentsHeader>
        <Flex justify="space-between" align="center">
          <UploadTitle>上传文件</UploadTitle>
          <Button
            type="text"
            size="small"
            icon={<CloseOutlined />}
            onClick={() => setAttachmentsOpen(false)}
            aria-label="收起附件面板"
          />
        </Flex>
      </AttachmentsHeader>
      <Attachments
        ref={attachmentsRef}
        beforeUpload={() => false}
        items={files}
        onChange={handleAttachmentsChange}
        placeholder={(type: string) =>
          type === 'drop'
            ? { title: '拖拽文件到此处' }
            : {
                icon: <CloudUploadOutlined />,
                title: '上传文件',
                description: '点击或拖拽文件到此区域上传',
              }
        }
      />
    </AttachmentsPanel>
  );

  // info 快捷操作按钮行（浮动在输入框上方）
  // info 内置联网搜索和推理/思考切换按钮，与外部 quickActions 混合排列
  const quickActionsRow = useMemo(() => {
    return (
      <Flex gap="small" align="center" wrap="wrap">
        {/* info 外部快捷操作（Prompt 等） */}
        {quickActions?.map((action) => (
          <Button
            key={action.key}
            icon={action.icon}
            size="small"
            onClick={action.onClick}
            disabled={disabled || isGenerating}
          >
            {action.label}
          </Button>
        ))}
        {/* info 内置：联网搜索切换 */}
        <Button
          key="web-search-toggle"
          icon={<SearchOutlined />}
          size="small"
          type={webSearchEnabled ? 'primary' : 'default'}
          onClick={() => setWebSearchEnabled(!webSearchEnabled)}
          disabled={disabled || isGenerating}
        >
          搜索
        </Button>
        {/* info 内置：运行时模式切换（由 showPermissionModeToggle 控制显隐，Edge 已禁用） */}
        {showPermissionModeToggle && (
          <Button
            key="mode-toggle"
            icon={<CodeOutlined />}
            size="small"
            type={permissionMode === 'plan' ? 'primary' : 'default'}
            onClick={() =>
              setPermissionMode((prev) =>
                prev === 'plan' ? 'default' : 'plan',
              )
            }
            disabled={disabled || isGenerating}
          >
            {permissionMode === 'plan' ? 'Plan 模式' : '问答模式'}
          </Button>
        )}
        {/* info Claude 权限子模式选择器（Plan 模式下显示） */}
        {showPermissionModeToggle && permissionMode === 'plan' && (
          <ClaudePermissionModeSelector
            value={
              featureAgentConfig.claudePermissionMode ??
              featureAgentConfig.permissionMode
            }
            onChange={(mode) =>
              updateFeatureAgentConfig({ claudePermissionMode: mode })
            }
            visible={permissionMode === 'plan'}
          />
        )}
        {/* info 内置：MCP 连接状态徽章（连接异常时显示） */}
        <McpConnectionBadge />
        {/* info 内置：知识库选择器（Popover 包裹多选 Select） */}
        {knowledgeBaseOptions.length > 0 && (
          <Popover
            open={kbSelectorOpen}
            onOpenChange={setKbSelectorOpen}
            trigger="click"
            placement="topLeft"
            arrow={false}
            content={
              <div style={{ width: 240, padding: '4px 0' }}>
                <div
                  style={{
                    padding: '0 8px 8px',
                    fontWeight: 600,
                    fontSize: 13,
                    color: 'var(--text-primary)',
                  }}
                >
                  选择知识库
                </div>
                <Select
                  mode="multiple"
                  value={knowledgeBaseIds}
                  onChange={handleKbSelectChange}
                  options={kbSelectOptions}
                  style={{ width: '100%' }}
                  placeholder="搜索知识库..."
                  notFoundContent="暂无可用知识库"
                  maxTagCount={3}
                  size="small"
                  autoFocus
                />
                {knowledgeBaseIds.length > 0 && (
                  <div
                    style={{
                      padding: '8px 8px 0',
                      display: 'flex',
                      gap: 4,
                      flexWrap: 'wrap',
                    }}
                  >
                    {selectedKbNames.map((name) => (
                      <Tag
                        key={name}
                        closable
                        onClose={() => {
                          const id = knowledgeBaseOptions.find(
                            (kb) => kb.name === name,
                          )?.id;
                          if (id !== undefined) {
                            handleKbSelectChange(
                              knowledgeBaseIds.filter((n) => n !== id),
                            );
                          }
                        }}
                        style={{ margin: 0, fontSize: 11, lineHeight: '18px' }}
                      >
                        {name}
                      </Tag>
                    ))}
                  </div>
                )}
              </div>
            }
          >
            <Button
              key="kb-selector-toggle"
              icon={<DatabaseOutlined />}
              size="small"
              type={knowledgeBaseIds.length > 0 ? 'primary' : 'default'}
              disabled={disabled || isGenerating}
            >
              知识库
              {knowledgeBaseIds.length > 0 && ` (${knowledgeBaseIds.length})`}
            </Button>
          </Popover>
        )}
        {/* info 内置：推理/思考切换（仅 reasoning 模型显示） */}
        {isReasoningModel && (
          <Button
            key="thinking-toggle"
            icon={<BulbOutlined />}
            size="small"
            type={thinkingEnabled ? 'primary' : 'default'}
            onClick={() => setThinkingEnabled(!thinkingEnabled)}
            disabled={disabled || isGenerating}
          >
            思考
          </Button>
        )}
      </Flex>
    );
  }, [
    quickActions,
    webSearchEnabled,
    disabled,
    isGenerating,
    showPermissionModeToggle,
    permissionMode,
    featureAgentConfig.claudePermissionMode,
    featureAgentConfig.permissionMode,
    updateFeatureAgentConfig,
    knowledgeBaseOptions,
    kbSelectorOpen,
    knowledgeBaseIds,
    handleKbSelectChange,
    kbSelectOptions,
    selectedKbNames,
    isReasoningModel,
    thinkingEnabled,
  ]);

  // info 发送按钮
  const sendButton = (
    <SendButtonStyled
      onClick={handleSubmit}
      disabled={!draftText.trim() || isGenerating || disabled}
      $loading={isGenerating}
    >
      <SendOutlined />
    </SendButtonStyled>
  );

  return (
    <BarContainer
      ref={barRef}
      id="inputbar"
      data-topic-id={topicId}
      data-composer-dock-layer=""
    >
      <ComposerToolProvider
        initialState={{
          files: composerAttachments,
          selectedKnowledgeBases: composerKnowledgeBases,
        }}
        actions={{
          addNewTopic: () => {},
          onTextChange: (updater) => {
            if (typeof updater === 'function') {
              setDraftText(updater(draftText));
            } else {
              setDraftText(updater);
            }
          },
        }}
      >
        {/* info 快捷操作按钮行（浮动在输入框上方，可换行） */}
        {quickActionsRow}
        {/* info 智能文件操作标签（按附件类型生成可点击操作提示） */}
        {files.length > 0 && (
          <FileSupportTags
            files={files}
            onInsertText={(text) => {
              if (!editor) return;
              editor.commands.insertContent(text);
            }}
            onRemoveFile={handleRemoveFile}
          />
        )}
        {/* info 审批栏 / 提问卡片（渲染在输入框上方） */}
        {aboveSender}
        {/* info 附件面板 */}
        {attachmentsArea}
        {/* info 建议面板 + tiptap 编辑器（QuickPanelView 完整版，由 Provider 提供状态） */}
        <EditorArea>
          {inputAdapter && <QuickPanelView inputAdapter={inputAdapter} />}
          <EditorWrapper>
            <div style={{ position: 'relative' }}>
              <EditorContent editor={editor} className="composer-editor" />
            </div>
          </EditorWrapper>
        </EditorArea>
        {/* info 底部操作栏 */}
        <ComposerFooter>
          <Flex gap="small" align="center">
            {/* info 附件按钮（Dropdown：上传文件 / 选择本地文件） */}
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'upload',
                    icon: <CloudUploadOutlined />,
                    label: '上传文件',
                    onClick: () => setAttachmentsOpen((prev) => !prev),
                  },
                  {
                    key: 'select-local',
                    icon: <FolderOpenOutlined />,
                    label: '选择本地文件（支持多选）',
                    onClick: handleFileSelect,
                  },
                ],
              }}
              trigger={['click']}
            >
              <Badge count={files.length} size="small" offset={[-4, 4]}>
                <Button
                  type="text"
                  icon={<PaperClipOutlined style={{ fontSize: 18 }} />}
                  disabled={disabled}
                  aria-label="添加附件"
                  title="添加图片或文件"
                />
              </Badge>
            </Dropdown>
            {/* info 模型选择器组件 */}
            <ModelSelector
              models={models}
              selectedModelId={selectedModelId}
              onModelChange={onModelChange}
              menuItems={menuItems}
              permissionMode={permissionMode}
              planModelId={planModelId}
              smallModelId={smallModelId}
              onPlanModelChange={onPlanModelChange}
              onSmallModelChange={onSmallModelChange}
              open={modelSelectorOpen}
              onOpenChange={setModelSelectorOpen}
            />
            {/* info footer 前缀（如终端模式切换器） */}
            {senderPrefix}
          </Flex>
          <Flex align="center" gap="small">
            {/* info 字符计数 */}
            <CharCount $isOverLimit={draftText.length >= MAX_LENGTH}>
              {draftText.length} / {MAX_LENGTH}
            </CharCount>
            <Divider type="vertical" />
            {/* info 发送按钮或 extraFooter 替代 */}
            {extraFooter ? extraFooter(sendButton) : sendButton}
          </Flex>
        </ComposerFooter>
      </ComposerToolProvider>
    </BarContainer>
  );
}

// info 导出类型
export type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
