// info Edge 面板主体：与 IDE 编辑器右抽屉同一套 DOM（对话 Tab 栏 + editor-rail 面板）
// info 线程切换/重命名/删除/检索由 useEmbeddedChatRail 装配，消息/审批/模型来自嵌入会话
import React, { useEffect, useMemo, useState } from 'react';
import {
  AppShellProviders,
  composerSegmentsStore,
  useI18n,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useEmbeddedChatRail } from '../../../../ai/yunaPanel/useEmbeddedChatRail';
import { EmbeddedChatDock } from '../../../../ai/yunaPanel/EmbeddedChatDock';
import { useYunaPanelProps } from '../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../ai/yunaPanel/useYunaShellProviders';
import { useYunaModelVision } from '../../../../ai/yunaPanel/modelBridge';
import { EmbeddedEmptyLogo } from '../../../../ai/components/EmbeddedEmptyLogo';
import type { CapturedElement, EdgeYunaChatResult } from '../types';
import type { ElementSelectionControls } from '../../../layout';
import type { useUserThemeContext } from '../../../../../providers/userThemeConfig';

// info 面板主体 Props（嵌入会话 + 当前工作区根 + 宿主外观）
export interface EdgePanelViewProps {
  // info 嵌入会话（线程/原生运行态/capabilities 发送）
  embedded: EdgeYunaChatResult;
  // info 当前项目根（线程归属与工作区作用域）
  workspacePath?: string;
  // info 本轮联网搜索开关（Composer + 菜单受控）
  webSearch?: boolean;
  onWebSearchChange?: (next: boolean) => void;
  // info 元素选择控制器（来自内容区，支持时展示入口）
  elementSelection?: ElementSelectionControls;
  // info 已捕获的页面元素（消费后写入输入区并清空）
  capturedElement?: CapturedElement | null;
  // info 元素消费完成回调
  onElementConsumed?: () => void;
  // info 关闭面板回调（由 rail 的额外动作触发）
  onClose?: () => void;
  // info 主应用主题（作用域与应用一致）
  theme: ReturnType<typeof useUserThemeContext>['theme'];
}

// info 生成输入区片段 id
function createSegmentId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// info 把捕获元素整理成可读上下文文本（写入输入区，随消息发送）
function buildElementContextText(element: CapturedElement): string {
  const semantic = element.semantic;
  const lines = [
    '【页面元素上下文】',
    element.pageContext?.title ? `页面：${element.pageContext.title}` : '',
    element.pageContext?.url ? `地址：${element.pageContext.url}` : '',
    `元素：<${element.tagName}>`,
    semantic?.role ? `角色：${semantic.role}` : '',
    semantic?.accessibleName ? `名称：${semantic.accessibleName}` : '',
    element.elementIntent?.label ? `意图：${element.elementIntent.label}` : '',
    semantic?.domSummary ? `摘要：${semantic.domSummary}` : '',
    element.innerText ? `文本：${element.innerText.slice(0, 500)}` : '',
    `选择器：${element.selector}`,
  ];
  return lines.filter((line) => line.length > 0).join('\n');
}

// info Edge 面板主体：装配对话 Tab 栏与 yuna 面板
export const EdgePanelView: React.FC<EdgePanelViewProps> = ({
  embedded,
  workspacePath,
  webSearch,
  onWebSearchChange,
  elementSelection,
  capturedElement,
  onElementConsumed,
  onClose,
  theme,
}) => {
  // info 元素选择进行中（按钮态与控制器同步）
  const [elementSelecting, setElementSelecting] = useState(false);
  // info yuna 翻译函数（Tab 栏与面板文案使用本地化文案）
  const { t } = useI18n();
  // info 面板对话数据源
  const chat = embedded.source;
  // info 当前模型是否支持图片输入
  const imageUploadSupported = useYunaModelVision(embedded.native.currentThreadModelId ?? '');

  // info 对话消息数：原生会话直接消费线程消息
  const messageCount = embedded.native.persistedMessages.length;

  // info 对话 Tab 栏：线程列表/切换/新建/重命名/删除/检索与关闭按钮
  const rail = useEmbeddedChatRail({
    t,
    shell: embedded.shell,
    threads: embedded.threadsApi.threads.threads,
    currentId: embedded.threadsApi.threads.currentId,
    workspaceRoot: workspacePath,
    selectThread: embedded.threadsApi.selectThread,
    createThread: embedded.threadsApi.createThread,
    refreshThreads: async () => {
      await embedded.threadsApi.threads.refreshThreads();
    },
    awaitingReply: embedded.native.awaitingReply,
    onClose,
  });

  // info 空态占位：仅一个居中 logo（无背景、无快捷指令）
  const aboveMessages = useMemo(
    () => (messageCount === 0 && !chat.isStreaming ? <EmbeddedEmptyLogo /> : null),
    [chat.isStreaming, messageCount],
  );

  // info 面板必填 props（真实数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath,
    composerLocked: false,
    imageUploadSupported,
    webSearch,
    onWebSearchChange,
  });
  // info 捕获元素消费：整理为文本片段写入输入区，结束选择态
  useEffect(() => {
    if (!capturedElement) {
      return;
    }
    const text = buildElementContextText(capturedElement);
    if (text) {
      composerSegmentsStore.forScope(panelProps.composerScope).setMain((prev) => [
        ...prev,
        { id: createSegmentId(), kind: 'text', text },
      ]);
    }
    setElementSelecting(false);
    onElementConsumed?.();
  }, [capturedElement, onElementConsumed, panelProps.composerScope]);

  // info 切换元素选择（不支持时不渲染入口）
  const toggleElementSelection = () => {
    if (!elementSelection) {
      return;
    }
    if (elementSelecting) {
      elementSelection.disableElementSelection();
      setElementSelecting(false);
      return;
    }
    if (elementSelection.enableElementSelection()) {
      setElementSelecting(true);
    }
  };
  // info 输入区底部扩展：页面元素选择入口
  const elementFooter = elementSelection?.isElementSelectionSupported ? (
    <button
      type="button"
      className={`edge-element-select-btn${elementSelecting ? ' is-active' : ''}`}
      aria-pressed={elementSelecting}
      onClick={toggleElementSelection}
    >
      {elementSelecting ? t('app.elementSelectCancel') : t('app.elementSelect')}
    </button>
  ) : null;

  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath });

  return (
    <AppShellProviders {...shellProviders}>
      <EmbeddedChatDock
        rail={rail}
        panel={panelProps}
        aboveMessages={aboveMessages}
        footer={elementFooter}
      />
    </AppShellProviders>
  );
};
