/**
 * ChatInput 聊天输入组件
 * 使用 styled-components 和 antd Design Token
 */
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import {
  SendOutlined,
  StopOutlined,
  CloseOutlined,
  PaperClipOutlined,
  FileTextOutlined,
  VideoCameraOutlined,
  CustomerServiceOutlined,
  FileZipOutlined,
  FileOutlined,
  LoadingOutlined,
  AimOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import { Textarea } from '../../components/ui/textarea';
import { SkillPicker } from './components/SkillPicker';
import { invokeIpc } from '../../lib/api-client';
import { useFilesStagePaths, useFilesStageBuffer } from '../../apis/files';
import { useGatewayStore } from '../../stores/gateway';
import { useAgentsStore } from '../../stores/agents';
import { useChatStore } from '../../stores/chat';
import { useProviderStore } from '../../stores/providers';
import { rendererExtensionRegistry } from '../../extensions';
import type { AgentSummary } from '../../types/agent';
import { collectDroppedFiles } from './utils/collect-dropped-files';
import { getWorkspaceDisplayLabel } from '../../lib/workspace-context';
import { useSettingsStore } from '../../stores/settings';
import {
  InputContainer,
  InputWrapper,
  AttachmentsList,
  TargetTagContainer,
  TargetTagLabel,
  TargetTagButton,
  InputRow,
  TextareaContainer,
  IconButton,
  SendButton,
  AgentPickerDropdown,
  AgentPickerTitle,
  AgentListContainer,
  AgentPickerItemButton,
  AgentName,
  AgentModel,
  StatusBar,
  StatusIndicator,
  StatusDot,
  AttachmentPreviewContainer,
  ImagePreview,
  FilePreview,
  FileInfo,
  FileName,
  FileSize,
  Overlay,
  ErrorText,
  RemoveButton,
  SlashMenuContainer,
  SlashMenuItem,
  SlashCommandName,
  SlashCommandDesc,
  StyledWorkspaceSelect,
} from './ChatInputStyles';

/* 文件附件类型 */
export interface FileAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  stagedPath: string;
  preview: string | null;
  status: 'staging' | 'ready' | 'error';
  error?: string;
}

/* 本地 Slash 命令 UI 操作定义 */
interface ChatSlashCommand {
  name: string;
  description: string;
  execute: () => void;
}

/* ChatInput 组件属性 */
interface ChatInputProps {
  onSend: (params: {
    text: string;
    attachments?: FileAttachment[];
    targetAgentId?: string | null;
    skills?: string[];
  }) => void;
  onStop?: () => void;
  disabled?: boolean;
  sending?: boolean;
  isEmpty?: boolean;
  workspaceLabel?: string;
  workspacePath?: string;
  workspaceReadOnly?: boolean;
  onSelectWorkspace?: (path: string) => void;
}

/* 格式化文件大小 */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/* 根据MIME类型渲染文件图标 */
function FileIcon({
  mimeType,
  className,
  style,
}: {
  mimeType: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  if (mimeType.startsWith('video/'))
    return <VideoCameraOutlined className={className} style={style} />;
  if (mimeType.startsWith('audio/'))
    return <CustomerServiceOutlined className={className} style={style} />;
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml'
  )
    return <FileTextOutlined className={className} style={style} />;
  if (
    mimeType.includes('zip') ||
    mimeType.includes('compressed') ||
    mimeType.includes('archive') ||
    mimeType.includes('tar') ||
    mimeType.includes('rar') ||
    mimeType.includes('7z')
  )
    return <FileZipOutlined className={className} style={style} />;
  if (mimeType === 'application/pdf')
    return <FileTextOutlined className={className} style={style} />;
  return <FileOutlined className={className} style={style} />;
}

/* 将文件读取为base64 */
function readFileAsBase64(file: globalThis.File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      if (!dataUrl || !dataUrl.includes(',')) {
        reject(new Error(`Invalid data URL from FileReader for ${file.name}`));
        return;
      }
      const base64 = dataUrl.split(',')[1];
      if (!base64) {
        reject(new Error(`Empty base64 data for ${file.name}`));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () =>
      reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/* 主输入组件 */
export function ChatInput({
  onSend,
  onStop,
  disabled = false,
  sending = false,
  isEmpty = false,
  workspaceLabel,
  workspacePath,
  workspaceReadOnly = false,
  onSelectWorkspace,
}: ChatInputProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [targetAgentId, setTargetAgentId] = useState<string | null>(null);
  /* 已选中的技能列表 */
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [slashFilter, setSlashFilter] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);
  /* Provider snapshot 就绪标记，用于工作区切换时等待 provider 数据加载完成 */
  const providerSnapshotReadyRef = useRef(false);
  const gatewayStatus = useGatewayStore((s) => s.status);
  const agents = useAgentsStore((s) => s.agents);
  const currentAgentId = useChatStore((s) => s.currentAgentId);
  const newSession = useChatStore((s) => s.newSession);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);

  const recentWorkspacePaths = useSettingsStore((s) => s.recentWorkspacePaths);
  const workspaceLabelsFromStore = useSettingsStore((s) => s.workspaceLabels);
  const addRecentWorkspacePath = useSettingsStore((s) => s.addRecentWorkspacePath);

  /* 文件暂存路径请求hook */
  const [, filesStagePathsFetch] = useFilesStagePaths();
  /* 文件Buffer暂存请求hook */
  const [, filesStageBufferFetch] = useFilesStageBuffer();
  /* 存储fetch函数引用 */
  const filesStagePathsFetchRef = useRef(filesStagePathsFetch);
  filesStagePathsFetchRef.current = filesStagePathsFetch;
  const filesStageBufferFetchRef = useRef(filesStageBufferFetch);
  filesStageBufferFetchRef.current = filesStageBufferFetch;

  /* 当前Agent名称 */
  const currentAgentName = useMemo(
    () =>
      (agents ?? []).find((agent) => agent.id === currentAgentId)?.name ??
      currentAgentId,
    [agents, currentAgentId],
  );

  /* 可选择的Agent列表 */
  const mentionableAgents = useMemo(
    () => (agents ?? []).filter((agent) => agent.id !== currentAgentId),
    [agents, currentAgentId],
  );

  /* 当前选中的目标Agent */
  const selectedTarget = useMemo(
    () => (agents ?? []).find((agent) => agent.id === targetAgentId) ?? null,
    [agents, targetAgentId],
  );

  useEffect(() => {
    if (!targetAgentId) return;
    if (targetAgentId === currentAgentId) {
      setTargetAgentId(null);
      setPickerOpen(false);
      return;
    }
    if (!(agents ?? []).some((agent) => agent.id === targetAgentId)) {
      setTargetAgentId(null);
      setPickerOpen(false);
    }
  }, [agents, currentAgentId, targetAgentId]);

  const showAgentPicker = mentionableAgents.length > 0;
  const workspaceSelectorDisabled = workspaceReadOnly || disabled || sending || !onSelectWorkspace;

  /* 工作区选择选项列表 */
  const workspaceOptions = useMemo(() => {
    const options: { label: string; value: string }[] = [];
    for (const path of recentWorkspacePaths) {
      const label = getWorkspaceDisplayLabel(path, '默认工作区', workspaceLabelsFromStore);
      options.push({ label, value: path });
    }
    return options;
  }, [recentWorkspacePaths, workspaceLabelsFromStore]);

  /* 选择其他工作区 */
  const handleChooseOtherWorkspace = useCallback(async () => {
    if (workspaceSelectorDisabled || !onSelectWorkspace) return;
    try {
      const result = (await invokeIpc('dialog:open', {
        title: '选择工作区目录',
        properties: ['openDirectory', 'createDirectory'],
      })) as { canceled: boolean; filePaths?: string[] };
      const selected = result.filePaths?.[0]?.trim();
      if (!result.canceled && selected) {
        onSelectWorkspace(selected);
        addRecentWorkspacePath(selected);
      }
    } catch (err) {
      console.error('[ChatInput] 选择工作区失败:', err);
    } finally {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [onSelectWorkspace, addRecentWorkspacePath, workspaceSelectorDisabled]);

  /* 等待 provider snapshot 就绪（最多等待 5s，每 500ms 检查一次） */
  const waitForProviderSnapshot = useCallback(async (): Promise<boolean> => {
    if (providerSnapshotReadyRef.current) return true;
    const maxRetries = 10;
    for (let i = 0; i < maxRetries; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const state = useProviderStore.getState();
      if (state.accounts.length > 0) {
        providerSnapshotReadyRef.current = true;
        return true;
      }
    }
    return false;
  }, []);

  /* 工作区选择处理 */
  const handleWorkspaceSelect = useCallback(
    async (value: string) => {
      if (value === '__choose_other__') {
        handleChooseOtherWorkspace();
        return;
      }
      /* 等待 provider snapshot 就绪后再执行工作区切换，确保 provider 数据已加载 */
      await waitForProviderSnapshot();
      onSelectWorkspace?.(value);
      addRecentWorkspacePath(value);
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [onSelectWorkspace, addRecentWorkspacePath, handleChooseOtherWorkspace, waitForProviderSnapshot],
  );

  /* Slash 命令列表 */
  const slashCommands: ChatSlashCommand[] = useMemo(
    () => [
      {
        name: '/new',
        description: '新建对话',
        execute: () => {
          newSession();
          setSlashMenuOpen(false);
        },
      },
      {
        name: '/reset',
        description: '重置当前对话（删除并新建）',
        execute: () => {
          const keyToDelete = currentSessionKey;
          newSession();
          void deleteSession(keyToDelete).catch((err) => {
            console.warn('[ChatInput] Failed to reset previous session:', err);
          });
          setSlashMenuOpen(false);
        },
      },
      {
        name: '/clear',
        description: '清除当前对话消息',
        execute: () => {
          useChatStore.setState({ messages: [] });
          setSlashMenuOpen(false);
        },
      },
    ],
    [newSession, deleteSession, currentSessionKey],
  );

  /* 过滤后的 Slash 命令 */
  const filteredSlashCommands = useMemo(
    () => slashCommands.filter((cmd) => cmd.name.startsWith(`/${slashFilter}`)),
    [slashCommands, slashFilter],
  );

  /* 自动调整文本框高度 */
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [input]);

  /* 禁用时自动聚焦 */
  useEffect(() => {
    if (!disabled && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [disabled]);

  /* 目标Agent有效性检查 */
  useEffect(() => {
    if (!targetAgentId) return;
    if (targetAgentId === currentAgentId) {
      setTargetAgentId(null);
      setPickerOpen(false);
      return;
    }
    if (!(agents ?? []).some((agent) => agent.id === targetAgentId)) {
      setTargetAgentId(null);
      setPickerOpen(false);
    }
  }, [agents, currentAgentId, targetAgentId]);

  /* 点击外部关闭选择器 */
  useEffect(() => {
    if (!pickerOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const insideAgentPicker = pickerRef.current?.contains(target);
      if (!insideAgentPicker) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [pickerOpen]);

  /* 点击外部关闭 Slash 命令菜单 */
  useEffect(() => {
    if (!slashMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!slashMenuRef.current?.contains(event.target as Node)) {
        setSlashMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [slashMenuOpen]);

  /* 通过路径暂存文件或目录 */
  const stagePathFiles = useCallback(async (filePaths: string[]) => {
    if (filePaths.length === 0) return;

    const tempIds: string[] = [];
    for (const filePath of filePaths) {
      const tempId = crypto.randomUUID();
      tempIds.push(tempId);
      const fileName = filePath.split(/[\\/]/).pop() || 'file';
      setAttachments((prev) => [
        ...prev,
        {
          id: tempId,
          fileName,
          mimeType: '',
          fileSize: 0,
          stagedPath: '',
          preview: null,
          status: 'staging' as const,
        },
      ]);
    }

    try {
      console.log('[stagePathFiles] Staging files:', filePaths);
      const stagedResponse = await filesStagePathsFetchRef.current({
        data: { filePaths },
      });
      const staged = stagedResponse.data;
      console.log(
        '[stagePathFiles] Stage result:',
        staged?.map((s) => ({
          path: s?.stagedPath,
          name: s?.fileName,
          mimeType: s?.mimeType,
        })),
      );

      setAttachments((prev) => {
        let updated = [...prev];
        for (let i = 0; i < tempIds.length; i++) {
          const tempId = tempIds[i];
          const data = staged?.[i];
          if (data) {
            updated = updated.map((a) =>
              a.id === tempId
                ? {
                    ...a,
                    stagedPath: data.stagedPath,
                    fileName: data.fileName,
                    mimeType: data.mimeType,
                    fileSize: data.fileSize,
                    preview: data.preview,
                    status: 'ready' as const,
                  }
                : a,
            );
          } else {
            console.warn(
              `[stagePathFiles] No staged data for tempId=${tempId} at index ${i}`,
            );
            updated = updated.map((a) =>
              a.id === tempId
                ? { ...a, status: 'error' as const, error: 'Staging failed' }
                : a,
            );
          }
        }
        return updated;
      });
    } catch (err) {
      console.error('[stagePathFiles] Failed to stage files:', err);
      setAttachments((prev) =>
        prev.map((a) =>
          tempIds.includes(a.id)
            ? { ...a, status: 'error' as const, error: String(err) }
            : a,
        ),
      );
    }
  }, []);

  /* 选择文件并暂存 */
  const pickFiles = useCallback(async () => {
    try {
      const result = (await invokeIpc('dialog:open', {
        properties: ['openFile', 'multiSelections'],
      })) as { canceled: boolean; filePaths?: string[] };
      if (result.canceled || !result.filePaths?.length) return;

      await stagePathFiles(result.filePaths);
    } catch (err) {
      console.error('[pickFiles] Failed to stage files:', err);
    }
  }, [stagePathFiles]);

  /* 通过Buffer暂存文件 */
  const stageBufferFiles = useCallback(async (files: globalThis.File[]) => {
    for (const file of files) {
      const tempId = crypto.randomUUID();
      setAttachments((prev) => [
        ...prev,
        {
          id: tempId,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          stagedPath: '',
          preview: null,
          status: 'staging' as const,
        },
      ]);

      try {
        console.log(
          `[stageBuffer] Reading file: ${file.name} (${file.type}, ${file.size} bytes)`,
        );
        const base64 = await readFileAsBase64(file);
        console.log(`[stageBuffer] Base64 length: ${base64?.length ?? 'null'}`);
        const stagedResponse = await filesStageBufferFetchRef.current({
          data: {
            base64,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
          },
        });
        const staged = stagedResponse.data;
        console.log(
          `[stageBuffer] Staged: path=${staged?.stagedPath}, name=${staged?.fileName}`,
        );
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === tempId
              ? {
                  ...a,
                  stagedPath: staged?.stagedPath ?? '',
                  fileName: staged?.fileName ?? file.name,
                  mimeType: staged?.mimeType ?? file.type,
                  fileSize: staged?.fileSize ?? file.size,
                  preview: staged?.preview ?? null,
                  status: staged?.stagedPath ? 'ready' as const : 'error' as const,
                }
              : a,
          ),
        );
      } catch (err) {
        console.error(`[stageBuffer] Error staging ${file.name}:`, err);
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === tempId
              ? { ...a, status: 'error' as const, error: String(err) }
              : a,
          ),
        );
      }
    }
  }, []);

  /* 移除附件 */
  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const allReady =
    attachments.length === 0 || attachments.every((a) => a.status === 'ready');
  const hasFailedAttachments = attachments.some((a) => a.status === 'error');
  const canSend =
    (input.trim() || attachments.length > 0) &&
    allReady &&
    !disabled &&
    !sending;
  const canStop = sending && !disabled && !!onStop;

  /* 发送消息 */
  const handleSend = useCallback(async () => {
    if (!canSend) return;

    /* 检测 Slash 命令 */
    const trimmed = input.trim();
    const matchedCmd = slashCommands.find((cmd) => cmd.name === trimmed);
    if (matchedCmd) {
      matchedCmd.execute();
      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      return;
    }

    const readyAttachments = attachments.filter((a) => a.status === 'ready');
    const textToSend = input.trim();
    const attachmentsToSend =
      readyAttachments.length > 0 ? readyAttachments : undefined;
    console.log(
      `[handleSend] text="${textToSend.substring(0, 50)}", attachments=${attachments.length}, ready=${readyAttachments.length}, sending=${!!attachmentsToSend}`,
    );
    if (attachmentsToSend) {
      console.log(
        '[handleSend] Attachment details:',
        attachmentsToSend.map((a) => ({
          id: a.id,
          fileName: a.fileName,
          mimeType: a.mimeType,
          fileSize: a.fileSize,
          stagedPath: a.stagedPath,
          status: a.status,
          hasPreview: !!a.preview,
        })),
      );
    }
    setInput('');
    setAttachments([]);
    setSlashMenuOpen(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    /* 执行 beforeSend 扩展钩子 */
    if (rendererExtensionRegistry.hasChatBeforeSendHooks()) {
      const hookResult = await rendererExtensionRegistry.runChatBeforeSend({
        text: textToSend,
        attachments: attachmentsToSend,
        targetAgentId,
        skills: selectedSkills.length > 0 ? selectedSkills : undefined,
      });
      if (!hookResult.ok) {
        console.warn('[ChatInput] beforeSend 拦截:', hookResult.message);
        setInput(textToSend);
        setAttachments(attachments);
        return;
      }
    }

    onSend({
      text: textToSend,
      attachments: attachmentsToSend,
      targetAgentId,
      skills: selectedSkills.length > 0 ? selectedSkills : undefined,
    });
    setTargetAgentId(null);
    setPickerOpen(false);
    setSelectedSkills([]);
  }, [
    input,
    attachments,
    canSend,
    onSend,
    targetAgentId,
    slashCommands,
    selectedSkills,
  ]);

  /* 停止生成 */
  const handleStop = useCallback(() => {
    if (!canStop) return;
    onStop?.();
  }, [canStop, onStop]);

  /* 键盘事件处理 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Backspace' && !input && targetAgentId) {
        setTargetAgentId(null);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        const nativeEvent = e.nativeEvent as KeyboardEvent;
        if (
          isComposingRef.current ||
          nativeEvent.isComposing ||
          nativeEvent.keyCode === 229
        ) {
          return;
        }
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend, input, targetAgentId],
  );

  /* 粘贴事件处理 */
  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedFiles: globalThis.File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        stageBufferFiles(pastedFiles);
      }
    },
    [stageBufferFiles],
  );

  const [dragOver, setDragOver] = useState(false);

  /* 拖拽悬停 */
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  }, []);

  /* 拖拽离开 */
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  }, []);

  /* 拖拽释放 */
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      if (!e.dataTransfer?.files?.length) return;

      const { pathFiles, bufferFiles } = collectDroppedFiles(e.dataTransfer);
      if (pathFiles.length > 0) {
        void stagePathFiles(pathFiles);
      }
      if (bufferFiles.length > 0) {
        void stageBufferFiles(bufferFiles);
      }
    },
    [stageBufferFiles, stagePathFiles],
  );

  return (
    <InputContainer
      $isEmpty={isEmpty}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {attachments.length > 0 && (
        <AttachmentsList>
          {attachments.map((att) => (
            <AttachmentPreview
              key={att.id}
              attachment={att}
              onRemove={() => removeAttachment(att.id)}
            />
          ))}
        </AttachmentsList>
      )}

      <InputWrapper $dragOver={dragOver}>
        {selectedTarget && (
          <TargetTagContainer>
            <TargetTagLabel>目标 Agent 已选择</TargetTagLabel>
            <TargetTagButton
              type="button"
              onClick={() => setTargetAgentId(null)}
              title="清除目标"
              aria-label={`已选择目标 Agent ${selectedTarget.name}，点击清除`}
            >
              <AimOutlined style={{ fontSize: 13 }} />
              <span>{selectedTarget.name}</span>
              <CloseOutlined style={{ fontSize: 14 }} />
            </TargetTagButton>
          </TargetTagContainer>
        )}

        <InputRow>
          <IconButton
            onClick={pickFiles}
            disabled={disabled || sending}
            title="添加附件"
          >
            <PaperClipOutlined style={{ fontSize: 16 }} />
          </IconButton>

          <SkillPicker
            selectedSkills={selectedSkills}
            onChange={setSelectedSkills}
            disabled={disabled || sending}
          />

          {showAgentPicker && (
            <div
              ref={pickerRef}
              style={{ position: 'relative', flexShrink: 0 }}
            >
              <IconButton
                $active={pickerOpen || !!selectedTarget}
                onClick={() => setPickerOpen((open) => !open)}
                disabled={disabled || sending}
                title={
                  selectedTarget
                    ? `已选择目标 Agent：${selectedTarget.name}`
                    : '选择目标 Agent'
                }
                aria-label={
                  selectedTarget
                    ? `已选择目标 Agent ${selectedTarget.name}`
                    : '选择目标 Agent'
                }
              >
                <AimOutlined style={{ fontSize: 16 }} />
              </IconButton>
              {pickerOpen && (
                <AgentPickerDropdown>
                  <AgentPickerTitle>
                    当前 Agent: {currentAgentName}
                  </AgentPickerTitle>
                  <AgentListContainer>
                    {mentionableAgents.map((agent) => (
                      <AgentPickerItem
                        key={agent.id}
                        agent={agent}
                        selected={agent.id === targetAgentId}
                        onSelect={() => {
                          setTargetAgentId(agent.id);
                          setPickerOpen(false);
                          requestAnimationFrame(() => textareaRef.current?.focus());
                        }}
                      />
                    ))}
                  </AgentListContainer>
                </AgentPickerDropdown>
              )}
            </div>
          )}
          <TextareaContainer>
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                const value = e.target.value;
                setInput(value);
                /* 检测 Slash 命令输入 */
                if (value.startsWith('/')) {
                  const filter = value.slice(1).split(/\s/)[0] ?? '';
                  setSlashFilter(filter);
                  setSlashMenuOpen(true);
                } else {
                  setSlashMenuOpen(false);
                }
              }}
              onKeyDown={handleKeyDown}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onPaste={handlePaste}
              placeholder={disabled ? '网关未连接' : ''}
              disabled={disabled}
              className="min-h-[40px] max-h-[200px] resize-none border-0 focus-visible:ring-0 focus-visible:ring-offset-0 shadow-none bg-transparent py-2.5 px-2 text-[15px] placeholder:text-muted-foreground/60 leading-relaxed"
              rows={1}
              style={{
                height: 40,
                minHeight: 40,
              }}
            />
          </TextareaContainer>

          {/* Slash 命令菜单 */}
          {slashMenuOpen && filteredSlashCommands.length > 0 && (
            <SlashCommandMenu
              ref={slashMenuRef}
              commands={filteredSlashCommands}
              onSelect={(cmd) => {
                cmd.execute();
                setInput('');
                setSlashMenuOpen(false);
                if (textareaRef.current) {
                  textareaRef.current.style.height = 'auto';
                }
              }}
            />
          )}

          <SendButton
            onClick={sending ? handleStop : handleSend}
            disabled={sending ? !canStop : !canSend}
            $canSend={!!(sending || canSend)}
            title={sending ? '停止' : '发送'}
          >
            {sending ? (
              <StopOutlined style={{ fontSize: 16 }} />
            ) : (
              <SendOutlined style={{ fontSize: 18 }} />
            )}
          </SendButton>
        </InputRow>
      </InputWrapper>

      <StatusBar>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            minWidth: 0,
            flex: 1,
          }}
        >
          {workspaceLabel && workspacePath && (
            <StyledWorkspaceSelect
              value={workspacePath}
              onChange={handleWorkspaceSelect as (value: unknown) => void}
              options={[
                ...workspaceOptions,
                { label: '选择其他工作区', value: '__choose_other__' },
              ]}
              disabled={workspaceSelectorDisabled}
              popupMatchSelectWidth={false}
              title={workspacePath}
              labelRender={() => (
                <><FolderOpenOutlined style={{ fontSize: 11 }} /><span>{workspaceLabel}</span></>
              )}
              optionRender={(option) => {
                const isSpecial = option.value === '__choose_other__';
                return (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 13,
                      fontWeight: isSpecial ? 500 : 400,
                      color: isSpecial ? 'hsl(var(--muted-foreground))' : 'hsl(var(--foreground))',
                    }}
                  >
                    <FolderOpenOutlined style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }} />
                    <span>{option.label as string}</span>
                  </div>
                );
              }}
            />
          )}
          <StatusIndicator>
            <StatusDot $running={gatewayStatus.state === 'running'} />
            <span>
              网关状态:{' '}
              {gatewayStatus.state === 'running'
                ? `已连接 (端口 ${gatewayStatus.port}${gatewayStatus.pid ? ` | pid: ${gatewayStatus.pid}` : ''})`
                : gatewayStatus.state}
            </span>
          </StatusIndicator>
        </div>
        {hasFailedAttachments && (
          <button
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontSize: '11px',
              color: 'hsl(var(--primary))',
              cursor: 'pointer',
              flexShrink: 0,
            }}
            onClick={() => {
              setAttachments((prev) =>
                prev.filter((att) => att.status !== 'error'),
              );
              void pickFiles();
            }}
          >
            重试失败的附件
          </button>
        )}
      </StatusBar>
    </InputContainer>
  );
}

/* 附件预览组件 */
function AttachmentPreview({
  attachment,
  onRemove,
}: {
  attachment: FileAttachment;
  onRemove: () => void;
}) {
  const isImage =
    attachment.mimeType.startsWith('image/') && attachment.preview;

  return (
    <AttachmentPreviewContainer>
      {isImage ? (
        <ImagePreview>
          <img src={attachment.preview!} alt={attachment.fileName} />
        </ImagePreview>
      ) : (
        <FilePreview>
          <FileIcon
            mimeType={attachment.mimeType}
            className="text-[20px] shrink-0"
            style={{ color: 'hsl(var(--muted-foreground))' }}
          />
          <FileInfo>
            <FileName>{attachment.fileName}</FileName>
            <FileSize>
              {attachment.fileSize > 0
                ? formatFileSize(attachment.fileSize)
                : '...'}
            </FileSize>
          </FileInfo>
        </FilePreview>
      )}

      {/* 暂存中遮罩 */}
      {attachment.status === 'staging' && (
        <Overlay $type="loading">
          <LoadingOutlined style={{ fontSize: 16 }} />
        </Overlay>
      )}

      {/* 错误遮罩 */}
      {attachment.status === 'error' && (
        <Overlay $type="error">
          <ErrorText>错误</ErrorText>
        </Overlay>
      )}

      <RemoveButton className="remove-button" onClick={onRemove}>
        <CloseOutlined style={{ fontSize: 12 }} />
      </RemoveButton>
    </AttachmentPreviewContainer>
  );
}

/* Agent选择项 */
function AgentPickerItem({
  agent,
  selected,
  onSelect,
}: {
  agent: AgentSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <AgentPickerItemButton
      type="button"
      onClick={onSelect}
      $selected={selected}
    >
      <AgentName>{agent.name}</AgentName>
      <AgentModel>{agent.modelDisplay}</AgentModel>
    </AgentPickerItemButton>
  );
}

/* Slash 命令菜单组件 */
const SlashCommandMenu = React.forwardRef<
  HTMLDivElement,
  {
    commands: ChatSlashCommand[];
    onSelect: (cmd: ChatSlashCommand) => void;
  }
>(function SlashCommandMenu({ commands, onSelect }, ref) {
  const [activeIndex, setActiveIndex] = useState(0);

  /* 键盘导航 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % commands.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(
          (prev) => (prev - 1 + commands.length) % commands.length,
        );
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (commands[activeIndex]) {
          onSelect(commands[activeIndex]);
        }
      }
    },
    [commands, activeIndex, onSelect],
  );

  /* 命令列表变化时重置索引 */
  useEffect(() => {
    setActiveIndex(0);
  }, [commands]);

  return (
    <SlashMenuContainer ref={ref} onKeyDown={handleKeyDown}>
      {commands.map((cmd, i) => (
        <SlashMenuItem
          key={cmd.name}
          $active={i === activeIndex}
          onClick={() => onSelect(cmd)}
          onMouseEnter={() => setActiveIndex(i)}
        >
          <SlashCommandName>{cmd.name}</SlashCommandName>
          <SlashCommandDesc>{cmd.description}</SlashCommandDesc>
        </SlashMenuItem>
      ))}
    </SlashMenuContainer>
  );
});
