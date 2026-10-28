// BubbleContent — 消息气泡内容渲染组件
// Process/Result 双区架构：Process（思考+工具）折叠组 + Result（最终文本+附件）始终展示
import React, { useMemo } from 'react';
// SafeMarkdown（自动注入主题 class）
import { SafeMarkdown } from '../../../base/SafeMarkdown';
// AI 局部主题（显式传入 SafeMarkdown，保持深色/浅色观感一致）
import { useAiSharedThemeContext } from '../../providers/AiSharedThemeProvider';
// 数学公式插件
import Latex from '@ant-design/x-markdown/plugins/Latex';
// KaTeX 样式
import 'katex/dist/katex.min.css';
// 样式组件
import styled, { css } from 'styled-components';
// 字体大小
import { FontSize } from '../../../../../styles/FontSize';
// 圆角 token
import { Radius } from '../../../../../styles/Radius';
// 间距 token
import { Spacing } from '../../../../../styles/Spacing';
// 消息 parts 类型
import type {
  YuanMessagePart,
  FilePart,
  ErrorPart,
  CitationPart,
  DataTranslationPart,
  KnowledgeRefPart,
} from '../../types/parts';
// 消息 parts 兼容守卫
import { isErrorPart, isCitationPart, isKnowledgeRefPart } from '../../types/parts';
// Part 投影系统 — Process/Result 双区分区
import { projectCompletedMessageParts, projectLiveMessageParts } from '../utils/messagePartLayouts';
// 文本内容提取工具
import { extractTextContent } from '../utils/messageExtractors';
// Process 折叠组组件
import { MessageProcessGroup } from './MessageProcessGroup';
// 文件附件卡片
import { FileCard } from './FileCard';
// 错误块渲染器
import { ErrorBlock } from './ErrorBlock/ErrorBlock';
// 引用来源展示组件
import { Sources } from './ToolRenderers/Sources';
// 知识引用展示组件
import { KnowledgeReferenceDisplay } from './KnowledgeReference';
// Token 指标展示组件
import { TokenMetrics } from './TokenMetrics/TokenMetrics';
// 翻译块渲染器
import { TranslationBlock } from './TranslationBlock/TranslationBlock';
// 超长消息折叠组件
import { CompactBlock } from './CompactBlock/CompactBlock';
// 占位块组件 - 流式输出无内容时显示骨架屏
import { XPlaceholderBlock } from './XPlaceholderBlock/XPlaceholderBlock';
// Markdown 组件映射
import { markdownComponents } from '../../utils/markdownComponents';

/** 空消息占位提示 — 无文本/思考/工具/文件时显示轻量提示 */
const EmptyMessageHint = styled.div`
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  opacity: 0.6;
  font-style: italic;
`;

/** @mention 标签容器 */
const MentionTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Spacing.XS};
  margin-bottom: ${Spacing.SM};
`;

/** @mention 单个标签 */
const MentionTag = styled.span`
  display: inline-flex;
  align-items: center;
  padding: 2px ${Spacing.SM};
  border-radius: ${Radius.Small};
  background: var(--primary-light);
  color: var(--primary);
  font-size: ${FontSize.Small};
  border: 1px solid var(--primary-alpha);
`;

/** Markdown 文本区域 — 用户消息强制白色文字，避免深色模式 XMarkdown 主题覆盖气泡蓝色背景 */
const TextContentCol = styled.div<{ $isUser?: boolean }>`
  flex: 1;
  min-width: 0;
  ${({ $isUser }) =>
    $isUser
      ? css`
          color: #ffffff;
          /* 强制覆盖 XMarkdown 主题对文字颜色的设置，确保蓝色气泡内始终白色文字 */
          p, span, li, h1, h2, h3, h4, h5, h6, div, blockquote, pre, code, em, strong, a {
            color: #ffffff;
          }
        `
      : ''}
`;

/** 文件附件区域 */
const FilePartsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Spacing.SM};
`;

/** XMarkdown 配置：支持数学公式渲染 */
const markdownConfig = { extensions: Latex() };

/** BubbleContent Props */
interface BubbleContentProps {
  /** 消息 parts 数组 */
  parts: YuanMessagePart[];
  /** 消息文本回退内容 */
  content: string;
  /** 是否正在流式输出 */
  isStreaming: boolean;
  /** 消息角色 */
  role: 'user' | 'assistant';
  /** @提及的模型 ID 列表 */
  mentionedModels?: string[];
  /** Token 用量信息 */
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  /** 是否 pending 态（文件附件显示骨架屏） */
  isPending?: boolean;
  /** 消息创建时间戳（用于 Process 组计时） */
  createdAt?: number;
  /** 是否显示骨架屏占位块（流式无内容时在内容区渲染） */
  showPlaceholder?: boolean;
  /** 重试回调（ErrorBlock 重试按钮） */
  onRetry?: () => void;
}

/** BubbleContent 组件 — 消息气泡内容渲染（Process/Result 双区架构） */
export const BubbleContent: React.FC<BubbleContentProps> = ({
  parts,
  content,
  isStreaming,
  role,
  mentionedModels,
  tokenUsage,
  isPending,
  createdAt,
  showPlaceholder,
  onRetry,
}) => {
  // AI 局部主题 — 交由 SafeMarkdown 显式应用，保持面板内深色/浅色观感
  const { theme } = useAiSharedThemeContext();

  // Process/Result 双区投影 — 流式消息使用 projectLiveMessageParts，已完成消息使用 projectCompletedMessageParts
  const { processEntries, resultEntries } = useMemo(() => {
    if (isStreaming) {
      return projectLiveMessageParts(parts);
    }
    return projectCompletedMessageParts(parts);
  }, [parts, isStreaming]);

  // 提取文本内容 — 从 Result parts 中提取
  const textContent = useMemo(
    () => extractTextContent(resultEntries, content),
    [resultEntries, content],
  );

  // 提取文件 parts — 从 Result parts 中提取
  const fileParts = useMemo(
    () => resultEntries.filter((p): p is FilePart => p.type === 'file'),
    [resultEntries],
  );

  // 提取错误 parts — 从 Result parts 中提取
  const errorParts = useMemo(
    () => resultEntries.filter((p): p is ErrorPart => isErrorPart(p)),
    [resultEntries],
  );

  // 提取引用/来源 parts — 从 Result parts 中提取
  const citationParts = useMemo(
    () => resultEntries.filter((p): p is CitationPart => isCitationPart(p)),
    [resultEntries],
  );

  // 提取知识引用 parts — 从 Result parts 中提取
  const knowledgeRefParts = useMemo(
    () => resultEntries.filter((p): p is KnowledgeRefPart => isKnowledgeRefPart(p)),
    [resultEntries],
  );

  // 提取翻译 parts — 从 Result parts 中提取
  const translationParts = useMemo(
    () => resultEntries.filter((p): p is DataTranslationPart => p.type === 'data-translation'),
    [resultEntries],
  );

  // 是否有 Process 内容（思考过程+工具调用）
  const hasProcessContent = processEntries.length > 0;

  // 流式输出配置 — 长文本关闭打字机动画以减少闪烁
  const streamingConfig = useMemo(
    () => ({ hasNextChunk: isStreaming, enableAnimation: textContent.length < 2000 }),
    [isStreaming, textContent.length],
  );

  // 判断是否显示空消息占位
  const showEmptyHint = useMemo(() => {
    return (
      !textContent &&
      !hasProcessContent &&
      fileParts.length === 0 &&
      translationParts.length === 0 &&
      !resultEntries.some((p) => isErrorPart(p) || isCitationPart(p))
    );
  }, [textContent, hasProcessContent, fileParts.length, translationParts.length, resultEntries]);

  return (
    <>
      {/* === Process 区 — 折叠组（思维链+工具调用+子智能体） === */}
      {role === 'assistant' && hasProcessContent && (
        <MessageProcessGroup
          entries={processEntries}
          isActive={isStreaming}
          messageCreatedAt={createdAt}
        />
      )}

      {/* === Result 区 — 始终展示（最终文本+附件+错误等） === */}

      {/* @mention 标签 — 在内容顶部渲染 */}
      {mentionedModels && mentionedModels.length > 0 && (
        <MentionTags>
          {mentionedModels.map((model) => (
            <MentionTag key={model}>@{model}</MentionTag>
          ))}
        </MentionTags>
      )}

      {/* Markdown 文本内容 — 含超长折叠（主题 class 由 SafeMarkdown 自动注入） */}
      {textContent ? (
        <TextContentCol $isUser={role === 'user'}>
          <CompactBlock text={textContent} maxLength={2000} truncateLength={500}>
            <SafeMarkdown
                theme={theme}
                paragraphTag="div"
                config={markdownConfig}
                streaming={streamingConfig}
                openLinksInNewTab
                components={markdownComponents}
              >
                {textContent}
              </SafeMarkdown>
            </CompactBlock>
          </TextContentCol>
        ) : (
        /* 空消息占位 — 流式无内容时显示骨架屏，否则显示空消息提示 */
        showEmptyHint && !showPlaceholder && <EmptyMessageHint>（无内容）</EmptyMessageHint>
      )}

      {/* 骨架屏占位块 — 流式输出最后一条 assistant 无内容时在内容区渲染 */}
      {showPlaceholder && !textContent && <XPlaceholderBlock status="connecting" />}

      {/* 翻译块渲染区域 */}
      {translationParts.length > 0 && (
        <>
          {translationParts.map((part) => (
            <TranslationBlock key={part.id} part={part} />
          ))}
        </>
      )}

      {/* 文件附件区域 */}
      {fileParts.length > 0 && (
        <FilePartsRow>
          {fileParts.map((part) => (
            <FileCard key={part.id} part={part} variant={role === 'user' ? 'info' : 'thumbnail'} isPending={isPending} />
          ))}
        </FilePartsRow>
      )}

      {/* 引用来源区域 */}
      {citationParts.length > 0 && (
        <Sources citations={citationParts} />
      )}

      {/* 知识引用区域 — 展示知识库搜索结果的引用来源 */}
      {knowledgeRefParts.length > 0 && (
        <>
          {knowledgeRefParts.map((part) => (
            <KnowledgeReferenceDisplay key={part.id} references={part.data.references} />
          ))}
        </>
      )}

      {/* 错误块渲染区域 */}
      {errorParts.length > 0 && (
        <>
          {errorParts.map((part) => (
            <ErrorBlock key={part.id} part={part} onRetry={onRetry} />
          ))}
        </>
      )}

      {/* Token 指标展示 — 仅 assistant 消息且有 token 数据时在末尾展示 */}
      {role === 'assistant' && tokenUsage && tokenUsage.totalTokens > 0 && (
        <TokenMetrics tokenUsage={tokenUsage} />
      )}
    </>
  );
};
