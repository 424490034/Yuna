// info Edge AI 侧栏容器：独立对话组件薄壳 + 浏览器域适配（信封 / 统一发送槽 / 探针 / 元素选择）
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  AgentChatWidget,
  useI18n,
} from '../../../../../../packages/agent-chat/src';
import type {
  AgentChatHostAdapter,
  AgentChatRuntimeHandle,
  AgentChatSlots,
} from '../../../../../../packages/agent-chat/src';
import { resolveAiShellPalette, useAiDrawerTheme } from '../../../../../styles/aiShellTheme';
import { Theme } from '../../../../../consts/theme';
import {
  registerUnifiedStreamSender,
  unregisterUnifiedStreamSender,
} from '../../../../../components/ai/base/transport/unifiedStreamSender';
import { useYunaFeatureWorkspace } from '../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import { EmbeddedEmptyLogo } from '../../../../ai/components/EmbeddedEmptyLogo';
import { buildBrowserFeatureEnvelope } from '../utils/browserFeatureEnvelope';
import { clearEdgeYunaProbe, setEdgeYunaProbe } from '../utils/edgeYunaProbe';
import type { CapturedElement, EdgeTabInfo } from '../types';
import type { ElementSelectionControls } from '../../../layout';
import type { EdgeWebViewRef } from '../../EdgeWebView';

// info 面板根容器：撑满侧栏并纵向排列，底色跟随主应用主题
const PanelFrame = styled.div<{ $background: string }>`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background-color: ${({ $background }) => $background};

  > .yuna-scope {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
`;

// info Edge 面板属性
export interface EdgePanelProps {
  // info 当前标签页上下文（URL/标题来自 useTabContext）
  tabInfo: EdgeTabInfo | null;
  // info 无标签页上下文时的兜底标题（面板头部已移除，仅保留入参兼容）
  title?: string;
  // info 当前工作区根（缺省时从窗口工作区读取）
  workspacePath?: string;
  // info 读取当前 WebView 引用（截图入口已移除，仅保留入参兼容）
  getWebViewRef?: () => EdgeWebViewRef | null;
  // info 页面元素选择控制器（内容区回传）
  elementSelection?: ElementSelectionControls;
  // info 已捕获页面元素（面板消费后清空）
  capturedElement?: CapturedElement | null;
  // info 元素消费完成回调
  onElementConsumed?: () => void;
  // info 自定义类名（沿用侧栏外层样式）
  className?: string;
  // info 关闭面板回调（由对话 Tab 栏关闭按钮触发）
  onClose?: () => void;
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

// info 元素选择 footer（插槽内渲染，可读 yuna i18n）
interface EdgeElementFooterProps {
  // info 元素选择控制器
  elementSelection: ElementSelectionControls;
  // info 当前是否处于选择态
  elementSelecting: boolean;
  // info 切换选择态
  onToggle: () => void;
}

// info 元素选择入口按钮
const EdgeElementFooter: React.FC<EdgeElementFooterProps> = ({
  elementSelection,
  elementSelecting,
  onToggle,
}) => {
  const { t } = useI18n();
  if (!elementSelection.isElementSelectionSupported) {
    return null;
  }
  return (
    <button
      type="button"
      className={`edge-element-select-btn${elementSelecting ? ' is-active' : ''}`}
      aria-pressed={elementSelecting}
      onClick={onToggle}
    >
      {elementSelecting ? t('app.elementSelectCancel') : t('app.elementSelect')}
    </button>
  );
};

// info Edge 面板：独立对话组件 + 浏览器域适配
export const EdgePanel: React.FC<EdgePanelProps> = (props) => {
  const { tabInfo, elementSelection, capturedElement, onElementConsumed, onClose } = props;
  // info 主应用当前主题
  const theme = useAiDrawerTheme();
  // info 抽屉固定工作区（线程/文件/知识库按此隔离）
  const featureWorkspace = useYunaFeatureWorkspace('edge');
  // info 元素选择进行中
  const [elementSelecting, setElementSelecting] = useState(false);
  // info 运行时命令集（元素上下文注入）
  const actionsRef = useRef<AgentChatRuntimeHandle | null>(null);
  // info 探针属主：防旧面板卸载时误清空新面板快照
  const probeOwnerRef = useRef<object>({});
  // info 当前标签页上下文 ref：切标签不重建适配器，发送时读取最新值
  const tabRef = useRef<{ url: string; title: string } | null>(null);
  tabRef.current = tabInfo ? { url: tabInfo.url, title: tabInfo.title } : null;

  // info 壳层配色：侧栏底色随主题切换
  const shellPalette = useMemo(() => resolveAiShellPalette(theme), [theme]);

  // info 浏览器域适配器：信封 / 统一发送槽 / 探针 / 命令集
  const adapter = useMemo<AgentChatHostAdapter>(
    () => ({
      threadScope: () => {
        const envelope = buildBrowserFeatureEnvelope({ browserTab: tabRef.current });
        return {
          featureType: envelope.featureType,
          featureContext: envelope.featureContext ? { ...envelope.featureContext } : undefined,
        };
      },
      registerSender: (send) => {
        const sender = (
          text: string,
          modelId?: string,
          capabilities?: Record<string, unknown>,
        ): void => {
          void send(text, { modelId, capabilities });
        };
        registerUnifiedStreamSender(sender);
        return () => unregisterUnifiedStreamSender(sender);
      },
      onStateChange: (snapshot) => {
        setEdgeYunaProbe(probeOwnerRef.current, {
          sessionId: snapshot.threadId ?? '',
          yunaThreadId: snapshot.threadId ?? '',
          isStreaming: snapshot.awaitingReply,
          messageCount: snapshot.messageCount,
          autoApprove: snapshot.autoApproveActive,
          unsupportedCapabilities: snapshot.unsupportedCapabilities,
        });
      },
      onActions: (actions) => {
        actionsRef.current = actions;
      },
    }),
    [],
  );

  // info 卸载时仅清空本面板写入的探针
  useEffect(() => {
    const owner = probeOwnerRef.current;
    return () => clearEdgeYunaProbe(owner);
  }, []);

  // info 捕获元素消费：整理为文本片段写入输入区，结束选择态
  useEffect(() => {
    if (!capturedElement) {
      return;
    }
    const text = buildElementContextText(capturedElement);
    if (text) {
      actionsRef.current?.appendComposerText(text);
    }
    setElementSelecting(false);
    onElementConsumed?.();
  }, [capturedElement, onElementConsumed]);

  // info 切换元素选择（不支持时不渲染入口）
  const toggleElementSelection = useCallback(() => {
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
  }, [elementSelection, elementSelecting]);

  // info 插槽：空态 logo + 元素选择 footer
  const slots = useMemo<AgentChatSlots>(
    () => ({
      emptyState: <EmbeddedEmptyLogo />,
      footer: elementSelection?.isElementSelectionSupported ? (
        <EdgeElementFooter
          elementSelection={elementSelection}
          elementSelecting={elementSelecting}
          onToggle={toggleElementSelection}
        />
      ) : undefined,
    }),
    [elementSelection, elementSelecting, toggleElementSelection],
  );

  return (
    <PanelFrame
      className={props.className}
      data-shell-theme={theme}
      $background={shellPalette.background}
    >
      <AgentChatWidget
        workspace={featureWorkspace ?? null}
        surface="browser"
        variant="compact"
        colorScheme={theme === Theme.Dark ? 'dark' : 'light'}
        adapter={adapter}
        slots={slots}
        onClose={onClose}
      />
    </PanelFrame>
  );
};

