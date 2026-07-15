// BubbleContent — 消息气泡内容渲染组件
// 集成 Think + ThoughtChain（思考过程/工具调用）和 SafeMarkdown（富文本渲染，含 L8 降级保护）
import React, { useCallback, useMemo, useState } from 'react';
// 思考链组件
import { Think, ThoughtChain } from '@ant-design/x';
// L8: SafeMarkdown 错误边界包装（降级纯文本，避免渲染崩溃）
import { SafeMarkdown } from '../Markdown/SafeMarkdown';
// 数学公式插件
import Latex from '@ant-design/x-markdown/plugins/Latex';
// KaTeX 样式
import 'katex/dist/katex.min.css';
// 样式组件
import styled from 'styled-components';
// 字体大小
import { FontSize } from '../../../../../styles/FontSize';
// Ant Design 图标
import { DownOutlined, RightOutlined } from '@ant-design/icons';
// 主题上下文
import { markdownComponents } from '../../utils/markdownComponents';
// 主题上下文
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
// 主题枚举
import { Theme } from '../../../../../consts/theme';
// 消息 parts 类型
import type {
  YuanMessagePart,
  ToolResultPart,
  FilePart,
  SubagentPart,
  ErrorPart,
  CitationPart,
  DataTranslationPart,
} from '../../types/parts';
// 思考链构建工具
import { buildThoughtChainItemsFromParts } from '../utils/messageThoughtChain';
// 文本内容提取工具
import { extractTextContent } from '../utils/messageExtractors';
// 子智能体输出卡片
import { SubagentBlock, parseSubagentPart } from './SubagentBlock';
import type { SubagentBlockProps } from './SubagentBlock';
// 文件附件卡片（所有 Agent 底层共享组件）
import { FileCard } from './FileCard';
// 错误块渲染器
import { ErrorBlock } from './ErrorBlock/ErrorBlock';
// 引用来源展示组件
import { Sources } from './ToolRenderers/Sources';
// Token 指标展示组件
import { TokenMetrics } from './TokenMetrics/TokenMetrics';
// 翻译块渲染器
import { TranslationBlock } from './TranslationBlock/TranslationBlock';
// 超长消息折叠组件
import { CompactBlock } from './CompactBlock/CompactBlock';
// info 消息大纲组件 — 长消息目录导航
import { MessageOutline } from './MessageOutline/MessageOutline';
// Task 5: MessagePartsRenderer 分组布局
import { MessagePartsRenderer } from './MessagePartsRenderer/MessagePartsRenderer';

// info 从 parts 中提取子智能体数据（tool-result JSON 或独立 SubagentPart 类型）
function extractSubagentBlocks(parts: YuanMessagePart[]): SubagentBlockProps[] {
  const blocks: SubagentBlockProps[] = [];
  for (const p of parts) {
    if (p.type === 'tool-result') {
      const tr = p as ToolResultPart;
      const subagent = parseSubagentPart(tr.result);
      if (subagent) {
        blocks.push(subagent);
      }
    }
    if (p.type === 'subagent') {
      const sp = p as SubagentPart;
      blocks.push({
        agentId: sp.agentId,
        agentName: sp.agentName,
        task: sp.task,
        status: sp.status,
        error: sp.error,
        parts: sp.parts,
      });
    }
  }
  return blocks;
}

/** 思考链头部工具栏 */
const ThinkHeaderToolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  margin-right: 8px;
`;

/** 展开/收起按钮 */
const ExpandButton = styled.button`
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 12px;
  padding: 2px 6px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 4px;
  transition: all 0.2s ease;

  &:hover {
    background: var(--edge-white-alpha-10);
    color: var(--text-primary);
  }
`;

/** 空消息占位提示 — 无文本/思考/工具/文件时显示轻量提示 */
const EmptyMessageHint = styled.div`
  font-size: 12px;
  color: var(--text-secondary);
  opacity: 0.6;
  font-style: italic;
`;

/** @mention 标签容器 */
const MentionTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
`;

/** @mention 单个标签 */
const MentionTag = styled.span`
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--primary-light);
  color: var(--primary);
  font-size: ${FontSize.Small};
  border: 0.5px solid var(--primary-alpha);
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
  /** 消息 ID，用于判断是否为最后一条（仅最新一条显示 loading） */
  messageId?: string;
  /** 最后一条 assistant 消息的 ID */
  lastAssistantId?: string | null;
  /** @提及的模型 ID 列表 */
  mentionedModels?: string[];
  /** Token 用量信息（仅在 assistant 消息且有数据时展示） */
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  /** Task 7: 是否 pending 态（文件附件显示骨架屏） */
  isPending?: boolean;
}

/** BubbleContent 组件 — 消息气泡内容渲染 */
export const BubbleContent: React.FC<BubbleContentProps> = ({
  parts,
  content,
  isStreaming,
  role,
  messageId: _messageId,
  lastAssistantId: _lastAssistantId,
  mentionedModels,
  tokenUsage,
  // Task 7: pending 态（文件附件骨架屏）
  isPending,
}) => {
  // info 获取当前主题
  const { theme } = useUserThemeContext();
  // 是否暗色主题
  const isDark = theme === Theme.Dark;
  // 思考过程展开状态
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  // ThoughtChain 节点展开状态
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);

  // 提取文本内容 — 复用共享 extractTextContent（过滤空白 part）
  const textContent = useMemo(
    () => extractTextContent(parts, content),
    [parts, content],
  );

  // 提取文件 parts
  const fileParts = useMemo(
    () => parts.filter((p): p is FilePart => p.type === 'file'),
    [parts],
  );

  // 提取错误 parts
  const errorParts = useMemo(
    () => parts.filter((p): p is ErrorPart => p.type === 'error'),
    [parts],
  );

  // info 提取引用/来源 parts
  const citationParts = useMemo(
    () => parts.filter((p): p is CitationPart => p.type === 'citation'),
    [parts],
  );

  // info 提取翻译 parts — 翻译结果块
  const translationParts = useMemo(
    () => parts.filter((p): p is DataTranslationPart => p.type === 'data-translation'),
    [parts],
  );

  // 构建 ThoughtChain 节点（仅 assistant 消息）
  const thoughtChainItems = useMemo(
    () =>
      role === 'assistant'
        ? buildThoughtChainItemsFromParts(parts, isStreaming)
        : [],
    [parts, isStreaming, role],
  );

  // 是否显示思考过程
  const shouldShowThinking = thoughtChainItems.length > 0;

  // 判断是否全部展开
  const isAllExpanded = useMemo(() => {
    const collapsibleKeys = thoughtChainItems
      .filter((item) => item.collapsible !== false)
      .map((item) => item.key || '');
    return (
      collapsibleKeys.length > 0 &&
      collapsibleKeys.every((key) => expandedKeys.includes(key))
    );
  }, [thoughtChainItems, expandedKeys]);

  // 处理思考过程展开/收起
  const handleThinkingExpand = useCallback((expanded: boolean) => {
    setThinkingExpanded(expanded);
  }, []);

  // 处理 ThoughtChain 节点展开/收起
  const handleThoughtChainExpand = useCallback((keys: string[]) => {
    setExpandedKeys(keys);
  }, []);

  // 全部展开
  const handleExpandAll = useCallback(() => {
    const allKeys = thoughtChainItems
      .filter((item) => item.collapsible !== false)
      .map((item) => item.key || '');
    setExpandedKeys(allKeys);
  }, [thoughtChainItems]);

  // 全部收起
  const handleCollapseAll = useCallback(() => {
    setExpandedKeys([]);
  }, []);

  // 流式输出配置 — 长文本关闭打字机动画以减少闪烁
  const streamingConfig = useMemo(
    () => ({ hasNextChunk: isStreaming, enableAnimation: textContent.length < 2000 }),
    [isStreaming, textContent.length],
  );

  // F38 子智能体输出块
  const subagentBlocks = useMemo(
    () => extractSubagentBlocks(parts),
    [parts],
  );

  return (
    <>
      {/* 思考过程区域 — 仅 assistant 消息且存在 reasoning/tool parts 时渲染 */}
      {shouldShowThinking && (
        <Think
          title={
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                width: '100%',
              }}
            >
              <span>思考过程{thoughtChainItems.length > 8 ? `（共 ${thoughtChainItems.length} 步）` : ''}</span>
              {thoughtChainItems.length > 1 && (
                <ThinkHeaderToolbar>
                  <ExpandButton
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isAllExpanded) {
                        handleCollapseAll();
                      } else {
                        handleExpandAll();
                      }
                    }}
                  >
                    {isAllExpanded ? (
                      <>
                        <DownOutlined style={{ fontSize: 10 }} />
                        全部收起
                      </>
                    ) : (
                      <>
                        <RightOutlined style={{ fontSize: 10 }} />
                        全部展开
                      </>
                    )}
                  </ExpandButton>
                </ThinkHeaderToolbar>
              )}
            </div>
          }
          loading={isStreaming}
          blink={isStreaming}
          expanded={thinkingExpanded}
          onExpand={handleThinkingExpand}
          styles={{
            root: {
              background: 'var(--background-secondary)',
              border: '0.5px solid var(--border-color)',
              borderRadius: 10,
              padding: 12,
              fontSize: 12,
              color: 'var(--text-secondary)',
              maxWidth: '100%',
              overflow: 'auto',
            },
          }}
        >
          <ThoughtChain
            items={thoughtChainItems}
            line="dashed"
            expandedKeys={expandedKeys}
            onExpand={handleThoughtChainExpand}
          />
        </Think>
      )}

      {/* 子智能体输出卡片 — 从 tool-result JSON 解析 */}
      {subagentBlocks.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          {subagentBlocks.map((block, idx) => (
            <SubagentBlock
              key={`${block.agentId}-${idx}`}
              agentId={block.agentId}
              agentName={block.agentName}
              task={block.task}
              status={block.status}
              error={block.error}
              parts={block.parts}
            />
          ))}
        </div>
      )}

      {/* @mention 标签 — 在内容顶部渲染 */}
      {mentionedModels && mentionedModels.length > 0 && (
        <MentionTags>
          {mentionedModels.map((model) => (
            <MentionTag key={model}>@{model}</MentionTag>
          ))}
        </MentionTags>
      )}

      {/* Markdown 文本内容 — 含大纲 + 超长折叠 */}
      {textContent ? (
        <div style={{ display: 'flex', gap: 12, position: 'relative' }}>
          {/* 消息大纲导航 */}
          <MessageOutline text={textContent} />
          {/* 文本内容区域 */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <CompactBlock text={textContent} maxLength={2000} truncateLength={500}>
              <SafeMarkdown
                paragraphTag="div"
                config={markdownConfig}
                streaming={streamingConfig}
                openLinksInNewTab
                components={markdownComponents}
                className={isDark ? 'x-markdown-light' : 'x-markdown-dark'}
              >
                {textContent}
              </SafeMarkdown>
            </CompactBlock>
          </div>
        </div>
      ) : (
        /* 空消息占位 — 无文本/思考/工具/文件/错误/引用时才显示，避免误判 */
        !shouldShowThinking &&
        subagentBlocks.length === 0 &&
        fileParts.length === 0 &&
        translationParts.length === 0 &&
        !parts.some((p) => p.type === 'error' || p.type === 'citation') && (
          <EmptyMessageHint>（无内容）</EmptyMessageHint>
        )
      )}

      {/* 翻译块渲染区域 - 每个翻译 part 渲染为译文/原文切换卡片 */}
      {translationParts.length > 0 && (
        <>
          {translationParts.map((part) => (
            <TranslationBlock key={part.id} part={part} />
          ))}
        </>
      )}

      {/* 文件附件区域 - 使用共享 FileCard 组件（所有 Agent 底层展示能力） */}
      {/* info 用户消息以文件信息卡片展示（图标+名称+路径），assistant 消息以缩略图预览展示 */}
      {fileParts.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {fileParts.map((part) => (
            <FileCard key={part.id} part={part} variant={role === 'user' ? 'info' : 'thumbnail'} isPending={isPending} />
          ))}
        </div>
      )}

      {/* Task 5: MessagePartsRenderer 分组布局 — 渲染工具调用/结果分组 */}
      {role === 'assistant' && parts.length > 0 && (
        <MessagePartsRenderer parts={parts} isStreaming={isStreaming} messageId={_messageId ?? ''} />
      )}

      {/* 引用来源区域 - 渲染 CitationPart 列表 */}
      {citationParts.length > 0 && (
        <Sources citations={citationParts} />
      )}

      {/* 错误块渲染区域 - 每个 error part 渲染为友好错误卡片 */}
      {errorParts.length > 0 && (
        <>
          {errorParts.map((part) => (
            <ErrorBlock key={part.id} part={part} />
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
