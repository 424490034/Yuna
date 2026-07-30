// info Inputbar — 基于 tiptap EditorContent + useComposerEditor 的输入栏组件
// info 替代原 @ant-design/x Sender + Suggestion + Attachments(Sender.Header) 方案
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
import {
  BulbOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  PaperClipOutlined,
  SearchOutlined,
  CodeOutlined,
  SendOutlined,
} from '@ant-design/icons';
import {
  Badge,
  Button,
  Divider,
  Flex,
  Popover,
  Select,
  Tag,
  type GetProp,
  type GetRef,
} from 'antd';
import type { MenuProps } from 'antd';
import styled, { css } from 'styled-components';
import { EditorContent } from '@tiptap/react';
import { useComposerEditor } from './composer/useComposerEditor';
import type { ComposerSerializedDraft, ComposerSerializedToken } from './composer/types';
import type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
import McpConnectionBadge from './McpConnectionBadge';
import { FileSupportTags } from './FileSupportTags';
import { ModelSelector } from './ModelSelector';
import { useOcrPreprocess } from './useOcrPreprocess';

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
}

// info 预设快捷短语列表（后续 T19-T22 做建议面板，暂不使用）
const PRESET_PHRASES: string[] = [
  '请帮我总结以下内容',
  '请翻译以下内容',
  '请用代码实现以下需求',
  '请帮我优化以下代码',
  '请解释以下概念',
  '请帮我生成一个计划',
  '请分析以下数据的趋势',
  '请帮我润色这段文字',
];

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
  transition: box-shadow 0.2s ease;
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

    p { margin: 0; }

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
  transition: transform 0.15s, opacity 0.15s;

  &:hover { opacity: 0.85; }
  &:active { transform: scale(0.95); }
  &:disabled { opacity: 0.4; cursor: not-allowed; }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  ${({ $loading }) => $loading && css`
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
    const originFile = (f as unknown as { originFileObj?: File }).originFileObj;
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

// info 输入栏主组件
export function Inputbar(props: InputbarProps): JSX.Element {
  const {
    topicId,
    onSubmit,
    onStop,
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
  } = props;

  // info 编辑器序列化文本（用于字符计数和发送按钮禁用判断）
  const [draftText, setDraftText] = useState('');

  // info tiptap 编辑器 hook
  const { editor, getSerializedDraft, clear } = useComposerEditor({
    placeholder,
    onUpdate: (draft: ComposerSerializedDraft) => {
      setDraftText(draft.text);
    },
  });

  // info 附件文件列表（antdx Attachments 管理的 UploadFile 格式）
  const [files, setFiles] = useState<GetProp<AttachmentsProps, 'items'>>([]);

  // info 附件面板展开状态
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);

  // info Web 搜索开关状态
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);

  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  const [permissionMode, setPermissionMode] = useState<'default' | 'plan'>(
    'default',
  );

  // info 推理/思考开关状态
  const [thinkingEnabled, setThinkingEnabled] = useState(false);

  // info 知识库选择器弹窗展开状态
  const [kbSelectorOpen, setKbSelectorOpen] = useState(false);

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

  // info 用 ref 追踪最新的 handleSubmit，避免 tiptap 编辑器 handleKeyDown 闭包过期
  const handleSubmitRef = useRef<() => void>(() => {});

  // info 提交消息：从编辑器获取序列化 draft，组装 SendMessagePayload 并清空状态
  const handleSubmit = useCallback(
    async () => {
      if (!editor || disabled || isGenerating) return;
      const draft = getSerializedDraft();
      if (!draft || !draft.text.trim()) return;

      // info 将 UploadFile 列表转换为 FileUIPart（base64）
      const fileParts =
        files.length > 0 ? await convertToFileUIParts(files) : [];

      // info OCR 预处理：对图片附件提取文字
      let ocrText = '';
      if (enableOcr && fileParts.length > 0) {
        try {
          ocrText = await preprocessWithOcr(fileParts);
        } catch {
          // OCR 失败不影响消息发送
        }
      }

      // info 组装发送负载，包含 tokens
      const payload: SendMessagePayload = {
        text: ocrText ? `${draft.text}\n\n${ocrText}` : draft.text,
        files: fileParts.length > 0 ? fileParts : undefined,
        webSearch: webSearchEnabled || undefined,
        thinking: thinkingEnabled || undefined,
        knowledgeBaseIds:
          knowledgeBaseIds.length > 0 ? knowledgeBaseIds : undefined,
        permissionMode,
        // info P1: Plan 模式多模型参数
        ...(permissionMode === 'plan' && planModelId ? { planModelId } : {}),
        ...(permissionMode === 'plan' && smallModelId ? { smallModelId } : {}),
      };

      onSubmit(payload);
      clear();
      setFiles([]);
      setAttachmentsOpen(false);
    },
    [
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
    ],
  );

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
          return false;
        },
        handlePaste: (_, event) => {
          const items = event.clipboardData?.files;
          if (items && items.length > 0) {
            for (const file of Array.from(items)) {
              attachmentsRef.current?.upload(file);
            }
            setAttachmentsOpen(true);
            return true;
          }
          return false;
        },
      },
    });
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

  // info 附件区域（独立 Attachments，展开/收起由 attachmentsOpen 控制）
  const attachmentsArea = attachmentsOpen && (
    <AttachmentsPanel>
      <AttachmentsHeader>
        <Flex justify="space-between" align="center">
          <UploadTitle>上传文件</UploadTitle>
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
    <BarContainer ref={barRef} data-topic-id={topicId}>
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
      {/* info tiptap 编辑器 */}
      <EditorWrapper>
        <EditorContent editor={editor} className="composer-editor" />
      </EditorWrapper>
      {/* info 底部操作栏 */}
      <ComposerFooter>
        <Flex gap="small" align="center">
          {/* info 附件按钮 */}
          <Badge count={files.length} size="small" offset={[-4, 4]}>
            <Button
              type="text"
              icon={<PaperClipOutlined style={{ fontSize: 18 }} />}
              onClick={() => setAttachmentsOpen((prev) => !prev)}
              disabled={disabled}
              aria-label="添加附件"
              title="添加图片或文件"
            />
          </Badge>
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
    </BarContainer>
  );
}

// info 导出类型
export type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
