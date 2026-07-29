// info Inputbar — 基于 antdx Sender + Suggestion + Attachments 的输入栏组件
// info 替代原 InputbarCore/SendMessageButton/QuickPanel 等 8 个自研子组件
import { useState, useCallback, useEffect, useMemo, useRef, type JSX } from 'react';
import type { ReactNode } from 'react';
import { Attachments, Sender, Suggestion } from '@ant-design/x';
import type { AttachmentsProps } from '@ant-design/x';
import {
  AntDesignOutlined,
  BulbOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  PaperClipOutlined,
  SearchOutlined,
  CodeOutlined,
} from '@ant-design/icons';
import {
  Badge,
  Button,
  Divider,
  Dropdown,
  Flex,
  Popover,
  Select,
  Tag,
  type GetProp,
  type GetRef,
} from 'antd';
import type { MenuProps } from 'antd';
import styled from 'styled-components';
import type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
import { getModelIconPath } from '../../../../../features/openclaw/lib/model-icons';
import McpConnectionBadge from './McpConnectionBadge';
import { FileSupportTags } from './FileSupportTags';
import { useOcrPreprocess } from './useOcrPreprocess';
import { useAiSharedThemeContext } from '../../providers/AiSharedThemeProvider';
import { Theme } from '../../../../../consts/theme';

// info Sender 实例引用类型
type SenderRef = GetRef<typeof Sender>;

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
  // info 点击回调，接收当前输入值，可返回新值
  onClick: () => void;
}

// info Inputbar 主组件 Props
export interface InputbarProps {
  // info 话题 ID
  topicId: string;
  // info 提交负载回调（文本 + 附件 + 能力标记）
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
  // info 输入框上方内容（审批栏、提问卡片等，渲染在 quickActions 和 Sender 之间）
  aboveSender?: ReactNode;
  // info Sender footer 前缀内容（渲染在模型选择器旁边，如终端模式切换器）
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
}

// info 预设快捷短语列表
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
  /* info 通用阴影色：globals.css 未定义 --shadow-color，使用标准黑色低透明度 */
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

// info Suggestion 快捷短语项（需要 value 字段以匹配 SuggestionItem 类型）
const SUGGESTION_ITEMS = PRESET_PHRASES.map((phrase) => ({
  value: phrase,
  label: phrase,
}));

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
  } = props;

  // info 获取当前主题（用于图标 invert 滤镜条件判断）
  const { theme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;

  // info 输入文本状态
  const [value, setValue] = useState('');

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

  // info Sender 引用
  const senderRef = useRef<SenderRef>(null);

  // info Attachments 引用（用于粘贴文件时程序化添加）
  const attachmentsRef = useRef<AttachmentsRef>(null);

  // info OCR 预处理
  const { preprocessWithOcr } = useOcrPreprocess();

  // info 输入栏根节点引用（用于修复 antdx #1873 空格拦截）
  const barRef = useRef<HTMLDivElement>(null);

  // info 修复 antdx #1873：Suggestion 内部用 Cascader(BaseSelect) 包裹 Sender，
  // info BaseSelect 会拦截空格 keydown 导致无法输入空格；在捕获阶段仅对空格停止传播，
  // info 恢复空格输入（不影响方向键/Enter/Esc 及 Suggestion 的下拉导航）
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const handleKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        e.stopPropagation();
      }
    };
    el.addEventListener('keydown', handleKeyDownCapture, true);
    return () => {
      el.removeEventListener('keydown', handleKeyDownCapture, true);
    };
  }, []);

  // info 是否有可用模型
  const hasModels =
    models && models.length > 0 && selectedModelId !== undefined;

  // info 提交消息：组装 SendMessagePayload 并清空状态
  const handleSubmit = useCallback(
    async (msg: string) => {
      const trimmed = msg.trim();
      if (!trimmed || disabled || isGenerating) return;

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

      // info 组装发送负载
      const payload: SendMessagePayload = {
        text: ocrText ? `${trimmed}\n\n${ocrText}` : trimmed,
        files: fileParts.length > 0 ? fileParts : undefined,
        webSearch: webSearchEnabled || undefined,
        thinking: thinkingEnabled || undefined,
        knowledgeBaseIds:
          knowledgeBaseIds.length > 0 ? knowledgeBaseIds : undefined,
        permissionMode,
      };

      onSubmit(payload);
      setValue('');
      setFiles([]);
      setAttachmentsOpen(false);
      senderRef.current?.clear?.();
    },
    [
      disabled,
      isGenerating,
      files,
      webSearchEnabled,
      thinkingEnabled,
      knowledgeBaseIds,
      onSubmit,
      enableOcr,
      preprocessWithOcr,
      permissionMode,
    ],
  );

  // info 文本变化处理，截断超过 MAX_LENGTH 的内容
  const handleChange = useCallback((v: string) => {
    setValue(v.slice(0, MAX_LENGTH));
  }, []);

  // info 快捷短语选择处理
  const handleSuggestionSelect = useCallback((itemVal: string) => {
    setValue((prev) => {
      const separator = prev.length > 0 && !prev.endsWith('\n') ? '\n' : '';
      const next = prev + separator + itemVal;
      return next.slice(0, MAX_LENGTH);
    });
  }, []);

  // info 删除单个附件（供 FileSupportTags 使用）
  const handleRemoveFile = useCallback((uid: string) => {
    setFiles((prev) => prev.filter((f) => String(f.uid) !== uid));
  }, []);

  // info 粘贴文件处理 — 通过 Attachments ref 程序化上传
  const handlePasteFile = useCallback(
    (pastedFiles: FileList) => {
      // info 所有模型均接受文件附件（发送方式由后端按「多模态」开关决定：视觉模型内联 image_url / 纯文本模型传文件路径）
      if (disabled || isGenerating) return;
      for (const file of pastedFiles) {
        attachmentsRef.current?.upload(file);
      }
      setAttachmentsOpen(true);
    },
    [disabled, isGenerating],
  );

  // info 附件列表变更回调
  const handleAttachmentsChange = useCallback(
    (info: { fileList: GetProp<AttachmentsProps, 'items'> }) => {
      setFiles(info.fileList);
    },
    [],
  );

  // info 处理菜单项，给 img 图标添加 invert(1) 确保暗色主题可见
  function addInvertToMenuIcon(
    item: NonNullable<MenuProps['items']>[number],
    isDark: boolean,
  ): typeof item {
    if (!item || typeof item !== 'object' || !('icon' in item)) return item;
    const node = item as unknown as Record<string, unknown>;
    const icon = node.icon;
    if (!icon || typeof icon !== 'object') return item;
    const el = icon as Record<string, unknown>;
    if (el.type !== 'img') return item;
    const existingProps =
      (el.props as unknown as Record<string, unknown>) || {};
    const existingStyle =
      (existingProps.style as unknown as Record<string, unknown>) || {};
    node.icon = {
      ...el,
      props: {
        ...existingProps,
        style: { ...existingStyle, filter: isDark ? 'invert(1)' : 'none' },
      },
    };
    return item;
  }

  // info 模型下拉菜单项（预构建，带 provider 图标），优先于 models 使用
  const dropdownMenuItems: MenuProps['items'] = useMemo(() => {
    // info 如果传入了预构建菜单项，直接用（含图标，追加 invert 滤镜）
    if (menuItems && menuItems.length > 0) {
      return menuItems.map((item) => addInvertToMenuIcon(item, isDark));
    }

    // info 否则从 models 构建
    return (
      models?.map((m) => {
        const iconPath = getModelIconPath(m.providerId);
        return {
          key: m.id,
          label: <span>{m.name}</span>,
          icon: iconPath ? (
            <img src={iconPath} alt="" style={{ width: 18, height: 18 }} />
          ) : (
            <AntDesignOutlined />
          ),
        };
      }) ?? []
    );
  }, [models, menuItems, isDark]);

  // info 模型选择回调
  const handleModelMenuClick = useCallback<NonNullable<MenuProps['onClick']>>(
    (info) => {
      onModelChange?.(info.key);
    },
    [onModelChange],
  );

  // info 当前选中模型名称
  const selectedModelLabel = useMemo(
    () => models?.find((m) => m.id === selectedModelId)?.name ?? '选择模型',
    [models, selectedModelId],
  );

  // info 当前选中模型图标
  const selectedModelIcon = useMemo(() => {
    // info 优先从预构建菜单项取图标（已有正确 provider 图标）
    if (menuItems && selectedModelId) {
      const found = menuItems.find(
        (m) =>
          m &&
          typeof m === 'object' &&
          'key' in m &&
          (m as unknown as Record<string, unknown>).key === selectedModelId,
      );
      if (found && typeof found === 'object' && 'icon' in found) {
        const icon = (found as unknown as Record<string, unknown>).icon;
        if (icon) return icon as JSX.Element;
      }
    }
    // info 从 models 的 providerId 构建
    const currentModel = models?.find((m) => m.id === selectedModelId);
    if (!currentModel) return <AntDesignOutlined />;
    const iconPath = getModelIconPath(currentModel.providerId);
    if (iconPath) {
      return (
        <img
          src={iconPath}
          alt=""
          style={{
            width: 18,
            height: 18,
            filter: isDark ? 'invert(1)' : 'none',
          }}
        />
      );
    }
    return <AntDesignOutlined />;
  }, [models, selectedModelId, menuItems, isDark]);

  // info 附件区域（Sender.Header 包裹 Attachments，点击附件按钮展开/收起）
  const sendHeader = (
    <Sender.Header
      title={<UploadTitle>上传文件</UploadTitle>}
      styles={{ content: { padding: 0 } }}
      open={attachmentsOpen}
      onOpenChange={setAttachmentsOpen}
      forceRender
    >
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
    </Sender.Header>
  );

  // info 构建 Sender footer
  const buildFooter = useCallback(
    (actionNode: ReactNode) => {
      // info 如果调用方提供了 extraFooter，委托给它
      if (extraFooter) {
        return extraFooter(actionNode);
      }

      // info 默认 footer：senderPrefix + 模型选择 + actionNode
      return (
        <Flex justify="space-between" align="center">
          <Flex gap="small" align="center">
            {/* info Sender footer 前缀（如终端模式切换器） */}
            {senderPrefix}
            {/* info 模型选择下拉 */}
            {hasModels && (
              <Dropdown
                menu={{
                  selectedKeys: selectedModelId ? [selectedModelId] : [],
                  onClick: handleModelMenuClick,
                  items: dropdownMenuItems,
                  style: { maxHeight: 300, overflow: 'auto' },
                }}
                trigger={['click']}
              >
                <Sender.Switch value={false} icon={selectedModelIcon}>
                  {selectedModelLabel}
                </Sender.Switch>
              </Dropdown>
            )}
          </Flex>
          <Flex align="center" gap="small">
            {/* info 字符计数 */}
            <CharCount $isOverLimit={value.length >= MAX_LENGTH}>
              {value.length} / {MAX_LENGTH}
            </CharCount>
            <Divider type="vertical" />
            {actionNode}
          </Flex>
        </Flex>
      );
    },
    [
      extraFooter,
      hasModels,
      selectedModelId,
      selectedModelLabel,
      selectedModelIcon,
      dropdownMenuItems,
      handleModelMenuClick,
      senderPrefix,
      value,
    ],
  );

  // info 快捷操作按钮行（浮动在 Sender 上方）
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

  return (
    <BarContainer ref={barRef} data-topic-id={topicId}>
      {/* info 快捷操作按钮行（浮动在输入框上方，可换行） */}
      {quickActionsRow}
      {/* info 智能文件操作标签（按附件类型生成可点击操作提示） */}
      {files.length > 0 && (
        <FileSupportTags
          files={files}
          onInsertText={(text) =>
            setValue((prev) => {
              const sep = prev.length > 0 && !prev.endsWith('\n') ? '\n' : '';
              return (prev + sep + text).slice(0, MAX_LENGTH);
            })
          }
          onRemoveFile={handleRemoveFile}
        />
      )}
      {/* info 审批栏 / 提问卡片（渲染在输入框上方） */}
      {aboveSender}
      {/* info Suggestion 包裹 Sender，/ 触发快捷指令 */}
      <Suggestion items={SUGGESTION_ITEMS} onSelect={handleSuggestionSelect}>
        {({ onTrigger, onKeyDown }) => (
          <Sender
            ref={senderRef}
            value={value}
            onChange={(v: string) => {
              onTrigger(v === '/');
              handleChange(v);
            }}
            onSubmit={(v: string) => void handleSubmit(v)}
            onCancel={onStop}
            loading={isGenerating}
            disabled={disabled}
            placeholder={placeholder}
            autoSize={{ minRows: 1, maxRows: 6 }}
            submitType="enter"
            header={sendHeader}
            footer={buildFooter}
            suffix={false}
            prefix={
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
            }
            onPasteFile={handlePasteFile}
            onKeyDown={onKeyDown}
          />
        )}
      </Suggestion>
    </BarContainer>
  );
}

// info 导出类型
export type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
