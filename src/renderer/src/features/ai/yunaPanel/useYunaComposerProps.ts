// info useYunaComposerProps — 组装 AgentChatPanel 输入区（sharedComposerProps）与草稿状态
// info 发送/中止/新建会话与附件均回落宿主真实能力，缺省时安全降级
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
  composerSegmentsStore,
  segmentsToWireText,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { ComposerSegment } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { buildYunaSendRequest, dispatchYunaSend } from './yunaSendAdapter';
import { useYunaComposerAttachments } from './useYunaComposerAttachments';
import type { YunaPanelProps } from './types';
// info 组件片段类型（与 yuna ComposerSegment 同一契约）
export type YunaComposerSegment = ComposerSegment;
// info 空实现：宿主未承载的输入区交互
const NOOP = (): void => undefined;
// info useYunaComposerProps 输入参数
export interface UseYunaComposerPropsParams {
  // info 翻译函数
  t: YunaPanelProps['t'];
  // info 宿主是否正在等待模型输出
  isStreaming: boolean;
  // info 宿主是否已有消息（决定占位文案）
  hasConversation: boolean;
  // info 真实发送（第三参透传结构化片段）
  sendMessage: (text: string, modelId?: string, segments?: YunaComposerSegment[]) => void | Promise<void>;
  // info 真实中止
  stopGeneration: () => void;
  // info 新建会话（可选）
  createSession?: () => void | Promise<void>;
  // info 消息内文件引用（可选）
  openFile?: (rel: string) => void;
  // info 是否存在已选中的有效模型（仅影响提示，不阻断发送）
  hasUsableModel: boolean;
  // info 是否配置了可选模型（区分"未配置"与"未选择"提示）
  hasModelOptions: boolean;
  // info 当前模型展示名（无模型时展示选择提示）
  modelPillLabel: string;
  // info 设置加载/保存失败原因（非阻塞提示）
  modelError: string | null;
  // info 模型保存中（胶囊展示 loading 并禁用重复选择）
  modelSaving?: boolean;
  // info 输入区锁定（快捷指令建会等宿主忙碌期间禁止发送，防并发建会）
  composerLocked?: boolean;
  // info 当前工作区（附件落盘不依赖，仅用于占位与目录展示）
  workspacePath?: string;
  // info 当前输入模式（模式芯片与 + 菜单高亮）
  composerMode?: YunaPanelProps['composerMode'];
  // info 当前模型是否支持图片输入（缺省不允许）
  imageUploadSupported?: boolean;
  // info 附件错误提示（缺省走 antd message.error）
  flashComposerAttachErr?: (msg: string) => void;
}
// info 输入区状态与 sharedComposerProps 的组装结果
export interface YunaComposerResult {
  // info 片段 store 作用域（每个嵌入宿主独立）
  composerScope: string;
  // info 发送门控（片段非空由输入区按订阅片段判断）
  composerSendReady: boolean;
  // info 当前重发锚点
  resendFromUserIndex: number | null;
  // info 输入区共享属性
  sharedComposerProps: YunaPanelProps['sharedComposerProps'];
  // info 面板级拖拽落盘入口（AgentChatPanel 拖拽区域）
  onChatPanelDropFiles: (files: File[]) => Promise<void>;
}
// info 组装输入区状态与共享属性
export function useYunaComposerProps(
  params: UseYunaComposerPropsParams,
): YunaComposerResult {
  const {
    t,
    isStreaming,
    hasConversation,
    sendMessage,
    stopGeneration,
    createSession,
    openFile,
    hasUsableModel,
    hasModelOptions,
    modelPillLabel,
    modelError,
    modelSaving = false,
    composerLocked = false,
    workspacePath,
    composerMode = 'ask',
    imageUploadSupported = false,
    flashComposerAttachErr,
  } = params;

  // info 真实回调使用 ref 固定，避免父级重渲染导致输入区属性失效
  const sendRef = useRef(sendMessage);
  sendRef.current = sendMessage;
  const stopRef = useRef(stopGeneration);
  stopRef.current = stopGeneration;
  const createRef = useRef(createSession);
  createRef.current = createSession;
  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  // info 锁定态使用 ref：发送回调不因锁定变化重建
  const lockedRef = useRef(composerLocked);
  lockedRef.current = composerLocked;
  // info 新建会话同步门闩：覆盖同一事件循环内的连续触发
  const newThreadPendingRef = useRef(false);
  // info 翻译与提示使用 ref 固定，保持新建回调引用稳定
  const translateRef = useRef(t);
  translateRef.current = t;
  // info 默认提示：走 antd 全局 message，避免建会失败无反馈
  const defaultFlash = useCallback((text: string): void => {
    void message.error(text);
  }, []);
  // info 提示函数（宿主可注入，测试无需渲染 antd 上下文）
  const flashRef = useRef(flashComposerAttachErr ?? defaultFlash);
  flashRef.current = flashComposerAttachErr ?? defaultFlash;

  // info 输入区持有的 DOM 引用
  const composerRichHeroRef = useRef<HTMLDivElement | null>(null);
  const composerRichBottomRef = useRef<HTMLDivElement | null>(null);
  const composerRichInlineRef = useRef<HTMLDivElement | null>(null);
  const plusAnchorHeroRef = useRef<HTMLDivElement | null>(null);
  const plusAnchorBottomRef = useRef<HTMLDivElement | null>(null);
  const plusAnchorInlineRef = useRef<HTMLDivElement | null>(null);
  const modelPillHeroRef = useRef<HTMLDivElement | null>(null);
  const modelPillBottomRef = useRef<HTMLDivElement | null>(null);
  const modelPillInlineRef = useRef<HTMLDivElement | null>(null);
  const composerGitBranchAnchorRef = useRef<HTMLButtonElement | null>(null);

  // info 草稿片段迁到外部 store（按嵌入宿主隔离作用域）：根组件不再因打字重渲染
  const composerScope = useRef(`embedded:${Math.random().toString(36).slice(2)}`).current;
  const scopedComposer = useMemo(
    () => composerSegmentsStore.forScope(composerScope),
    [composerScope],
  );
  const setComposerSegments = scopedComposer.setMain;
  const setInlineResendSegments = scopedComposer.setInline;
  // info 宿主卸载时清空本作用域片段，避免残留数据累积
  useEffect(() => () => scopedComposer.resetAll(), [scopedComposer]);
  const [resendFromUserIndex, setResendFromUserIndex] = useState<number | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  // info 新建会话进行中（输入区 loading / 防重复触发）
  const [newThreadPending, setNewThreadPending] = useState(false);
  // info 中止生成请求进行中（停止按钮 loading / 防重复触发）
  const [stopping, setStopping] = useState(false);
  // info 中止生成同步门闩：覆盖同一事件循环内的连续点击
  const stoppingRef = useRef(false);

  // info 发送门控：无模型时允许由旧内核取默认账户；锁定态禁止发送（片段非空由输入区判断）
  const composerSendReady = !composerLocked;

  // info 附件落盘/拖拽/图片选择：真实通道，壁纸入口无 workspace 也可用
  const attachments = useYunaComposerAttachments({
    t,
    workspacePath,
    setComposerSegments,
    composerRichHeroRef,
    composerRichBottomRef,
    flashComposerAttachErr,
  });

  // info 发送：wire 文本与结构化片段同口径交给宿主，片段不降级为纯文本
  const handleSend = useCallback(() => {
    // info 锁定期间忽略发送（防快捷指令建会与输入区并发发送）
    if (lockedRef.current) {
      return;
    }
    const segments = scopedComposer.getMain();
    const request = buildYunaSendRequest(segmentsToWireText(segments), segments);
    if (!request) {
      return;
    }
    setComposerSegments([]);
    dispatchYunaSend(sendRef.current, request);
  }, [scopedComposer, setComposerSegments]);

  // info 纯文本直发（语音转写等入口）：锁定期间忽略，空文本不发送
  const handleSendText = useCallback((text: string) => {
    if (lockedRef.current) {
      return;
    }
    const request = buildYunaSendRequest(text);
    if (!request) {
      return;
    }
    dispatchYunaSend(sendRef.current, request);
  }, []);

  // info 中止生成：请求期间保持 loading 并禁用重复点击，失败可见提示
  const handleAbort = useCallback(() => {
    if (stoppingRef.current) {
      return;
    }
    stoppingRef.current = true;
    setStopping(true);
    let task: Promise<void>;
    try {
      task = Promise.resolve(stopRef.current());
    } catch (error) {
      task = Promise.reject(error);
    }
    void task
      .catch(() => {
        flashRef.current(translateRef.current('app.stopAbortFailed'));
      })
      .finally(() => {
        stoppingRef.current = false;
        setStopping(false);
      });
  }, []);

  // info 新建会话：进行中忽略重复触发，Promise 结束（含失败）后复位
  const handleNewThread = useCallback(() => {
    if (newThreadPendingRef.current) {
      return;
    }
    const create = createRef.current;
    if (!create) {
      return;
    }
    newThreadPendingRef.current = true;
    setNewThreadPending(true);
    let task: Promise<void>;
    try {
      task = Promise.resolve(create());
    } catch (error) {
      task = Promise.reject(error);
    }
    void task
      .catch(() => {
        flashRef.current(translateRef.current('composer.newThreadFailed'));
      })
      .finally(() => {
        newThreadPendingRef.current = false;
        setNewThreadPending(false);
      });
  }, []);

  // info 打开消息内文件引用
  const handleOpenFile = useCallback((rel: string) => {
    openFileRef.current?.(rel);
  }, []);

  // info 输入区共享属性
  const sharedComposerProps = useMemo<YunaPanelProps['sharedComposerProps']>(() => ({
    composerRichHeroRef,
    composerRichBottomRef,
    composerRichInlineRef,
    plusAnchorHeroRef,
    plusAnchorBottomRef,
    plusAnchorInlineRef,
    modelPillHeroRef,
    modelPillBottomRef,
    modelPillInlineRef,
    composerMode,
    // info 嵌入面板开启面板内 +/@/斜杠/URL 浮层（IDE 由 AppShellOverlays 承载，不传该标记）
    composerOverlaysEnabled: true,
    // info 发送门控随锁定态变化（片段非空由输入区订阅判断）
    canSendReady: composerSendReady,
    hasConversation,
    composerPlaceholder: hasUsableModel
      ? t('composer.placeholder.agent')
      : `${hasModelOptions ? t('modelPicker.selectModel') : t('modelPicker.emptyHint')}${
          modelError ? ` · ${modelError}` : ''
        }`,
    followUpComposerPlaceholder: t('composer.followup.default'),
    plusMenuOpen,
    modelPickerOpen,
    modelPillLabel: hasUsableModel && modelPillLabel
      ? modelPillLabel
      : t('modelPicker.selectModel'),
    awaitingReply: isStreaming,
    newThreadPending,
    modelSaving,
    stopping,
    resendFromUserIndex,
    composerGitBranchAnchorRef,
    setPlusMenuAnchorSlot: NOOP,
    setModelPickerOpen,
    setPlusMenuOpen,
    setModelPickerAnchorSlot: NOOP,
    onAbort: handleAbort,
    onSend: handleSend,
    onSendText: handleSendText,
    onNewThread: handleNewThread,
    onExplorerOpenFile: handleOpenFile,
    onPickImages: attachments.onPickImages,
    imageUploadSupported,
    pickingImages: attachments.pickingImages,
    persistComposerAttachments: attachments.persistComposerAttachments,
    syncComposerOverlays: NOOP,
    setResendFromUserIndex,
    setInlineResendSegments,
    slashCommandKeyDown: () => false,
    atMentionKeyDown: () => false,
    urlCompletionKeyDown: () => false,
  }), [
    attachments.onPickImages,
    attachments.persistComposerAttachments,
    attachments.pickingImages,
    composerMode,
    composerSendReady,
    handleAbort,
    handleNewThread,
    handleOpenFile,
    handleSend,
    handleSendText,
    hasConversation,
    hasModelOptions,
    hasUsableModel,
    imageUploadSupported,
    isStreaming,
    modelError,
    modelPillLabel,
    modelPickerOpen,
    modelSaving,
    newThreadPending,
    plusMenuOpen,
    resendFromUserIndex,
    setInlineResendSegments,
    stopping,
    t,
  ]);

  return {
    composerScope,
    composerSendReady,
    resendFromUserIndex,
    sharedComposerProps,
    onChatPanelDropFiles: attachments.onChatPanelDropFiles,
  };
}
