/**
 * Chat Message Component
 * 使用 styled-components 和 antd Design Token
 */
import { useState, useCallback, useEffect, memo } from 'react';
import {
  StarFilled,
  CopyOutlined,
  CheckOutlined,
  DownOutlined,
  RightOutlined,
  ToolOutlined,
  ThunderboltOutlined,
  FileTextOutlined,
  VideoCameraOutlined,
  CustomerServiceOutlined,
  FileZipOutlined,
  FileOutlined,
  CloseOutlined,
  FolderOpenOutlined,
  ZoomInOutlined,
  LoadingOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { createPortal } from 'react-dom';
import { message as antdMessage } from 'antd';
import { invokeIpc } from '../../lib/api-client';
import type { RawMessage, AttachedFileMeta } from '../../stores/chat';
import { copyImageToClipboard, type ImageCopyTarget } from './utils/copy-image';
import {
  extractText,
  extractThinking,
  extractImages,
  extractToolUse,
  formatTimestamp,
  isUnresolvableImageUrl,
} from './message-utils';
import {
  MessageRow,
  AvatarContainer,
  ContentContainer,
  MessageBubbleContainer,
  UserText,
  MarkdownContainer,
  StreamingCursor,
  ThinkingBlockContainer,
  ThinkingBlockHeader,
  ThinkingBlockContent,
  ToolCardContainer,
  ToolCardHeader,
  ToolCardContent,
  ToolStatusBarContainer,
  ToolStatusItem,
  FileCardContainer,
  FileInfoContainer,
  FileNameText,
  FileSizeText,
  ImageThumbnailContainer,
  ImageHoverOverlay,
  ImagePreviewCardContainer,
  ImageLightboxContainer,
  ImageLightboxContent,
  LightboxButtonContainer,
  LightboxButton,
  HoverBar,
  TimestampText,
  CopyButton,
  ImageListContainer,
  FileListContainer,
  PlaceholderImageContainer,
  ToolSummaryBadgeContainer,
  ThinkingSummaryBadgeContainer,
} from './ChatMessageStyles';

/* ChatMessage 组件属性 */
interface ChatMessageProps {
  message: RawMessage;
  /** 文本覆盖，用于执行图折叠叙述后替换原始文本 */
  textOverride?: string;
  showThinking: boolean;
  showTools: boolean;
  /** 是否抑制工具卡片的显示（执行图已包含时使用） */
  suppressToolCards?: boolean;
  isStreaming?: boolean;
  streamingTools?: Array<{
    id?: string;
    toolCallId?: string;
    name: string;
    status: 'running' | 'completed' | 'error';
    durationMs?: number;
    summary?: string;
  }>;
}

/* 提取的图片类型 */
interface ExtractedImage {
  url?: string;
  data?: string;
  mimeType: string;
}

/**
 * 规范化 LaTeX 分隔符，使 remark-math 能识别
 * 将 \( \) 转换为 $...$，将 \[ \] 转换为 $$...$$
 * 跳过代码块内的内容，避免误转换
 */
function normalizeLatexDelimiters(input: string): string {
  if (!input || (input.indexOf('\\(') === -1 && input.indexOf('\\[') === -1)) {
    return input;
  }
  const parts = input.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (part.startsWith('```') || part.startsWith('`')) continue;
    let next = part.replace(
      /\\\[([\s\S]+?)\\\]/g,
      (_m, body: string) => `\n$$\n${body.trim()}\n$$\n`,
    );
    next = next.replace(
      /\\\(([\s\S]+?)\\\)/g,
      (_m, body: string) => `$${body}$`,
    );
    parts[i] = next;
  }
  return parts.join('');
}

/* 解析图片为可显示的src */
function imageSrc(img: ExtractedImage): string | null {
  if (img.url) return isUnresolvableImageUrl(img.url) ? null : img.url;
  if (img.data) return `data:${img.mimeType};base64,${img.data}`;
  return null;
}

/* 获取第一张可复制的助手图片 */
function getCopyableAssistantImageTarget(
  images: ExtractedImage[],
  attachedFiles: AttachedFileMeta[],
): ImageCopyTarget | null {
  const contentImage = images.find((img) => img.data);
  if (contentImage?.data) {
    return { base64: contentImage.data, mimeType: contentImage.mimeType };
  }

  const attachedImage = attachedFiles.find(
    (file) => file.mimeType.startsWith('image/') && file.preview?.startsWith('data:'),
  );
  return attachedImage
    ? {
        preview: attachedImage.preview,
        mimeType: attachedImage.mimeType,
      }
    : null;
}

/* 主消息组件 */
export const ChatMessage = memo(function ChatMessage({
  message,
  textOverride,
  showThinking,
  showTools,
  suppressToolCards = false,
  isStreaming = false,
  streamingTools = [],
}: ChatMessageProps) {
  const isUser = message.role === 'user';
  const role =
    typeof message.role === 'string' ? message.role.toLowerCase() : '';
  const isToolResult = role === 'toolresult' || role === 'tool_result';
  const text = textOverride ?? extractText(message);
  const hasText = text.trim().length > 0;
  const thinking = extractThinking(message);
  const images = extractImages(message);
  const tools = extractToolUse(message);
  const visibleThinking = showThinking ? thinking : null;
  const visibleTools = showTools && !suppressToolCards ? tools : [];

  const attachedFiles = message._attachedFiles || [];
  const assistantImageCopyTarget = !isUser
    ? getCopyableAssistantImageTarget(images, attachedFiles)
    : null;
  /* 灯箱图片状态 */
  const [lightboxImg, setLightboxImg] = useState<{
    src: string;
    fileName: string;
    filePath?: string;
    base64?: string;
    mimeType?: string;
  } | null>(null);

  /* 工具结果消息不在聊天UI中渲染 */
  if (isToolResult) return null;

  /* 判断是否有任何可渲染内容（包括隐藏摘要徽章） */
  const hasHiddenThinking = !showThinking && !!thinking;
  const hasHiddenTools = !showTools && tools.length > 0;
  const hasStreamingToolStatus = isStreaming && streamingTools.length > 0;
  if (
    !hasText &&
    !visibleThinking &&
    !hasHiddenThinking &&
    images.length === 0 &&
    visibleTools.length === 0 &&
    !hasHiddenTools &&
    attachedFiles.length === 0 &&
    !hasStreamingToolStatus
  )
    return null;

  return (
    <MessageRow $isUser={isUser}>
      {/* 头像 */}
      {!isUser && (
        <AvatarContainer>
          <StarFilled style={{ fontSize: 16 }} />
        </AvatarContainer>
      )}

      {/* 内容区 */}
      <ContentContainer $isUser={isUser}>
        {isStreaming && !isUser && streamingTools.length > 0 && (
          <ToolStatusBar tools={streamingTools} />
        )}

        {/* 思考过程 */}
        {visibleThinking && <ThinkingBlock content={visibleThinking} />}

        {/* 思考过程隐藏时的紧凑摘要 */}
        {!showThinking && thinking && <ThinkingSummaryBadge />}

        {/* 工具调用卡片 */}
        {visibleTools.length > 0 && (
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}
          >
            {visibleTools.map((tool, i) => (
              <ToolCard
                key={tool.id || i}
                name={tool.name}
                input={tool.input}
              />
            ))}
          </div>
        )}

        {/* 工具调用隐藏时的紧凑摘要 */}
        {!showTools && tools.length > 0 && (
          <ToolSummaryBadge count={tools.length} />
        )}

        {/* 用户消息图片 */}
        {isUser && images.length > 0 && (
          <ImageListContainer>
            {images.map((img, i) => {
              const src = imageSrc(img);
              if (!src) return null;
              return (
                <ImageThumbnail
                  key={`content-${i}`}
                  src={src}
                  fileName="image"
                  base64={img.data}
                  mimeType={img.mimeType}
                  onPreview={() =>
                    setLightboxImg({
                      src,
                      fileName: 'image',
                      base64: img.data,
                      mimeType: img.mimeType,
                    })
                  }
                />
              );
            })}
          </ImageListContainer>
        )}

        {/* 用户文件附件 */}
        {isUser && attachedFiles.length > 0 && (
          <FileListContainer>
            {attachedFiles.map((file, i) => {
              const isImage = file.mimeType.startsWith('image/');
              if (isImage && images.length > 0) return null;
              if (isImage) {
                return file.preview ? (
                  <ImageThumbnail
                    key={`local-${i}`}
                    src={file.preview}
                    fileName={file.fileName}
                    filePath={file.filePath}
                    mimeType={file.mimeType}
                    onPreview={() =>
                      setLightboxImg({
                        src: file.preview!,
                        fileName: file.fileName,
                        filePath: file.filePath,
                        mimeType: file.mimeType,
                      })
                    }
                  />
                ) : (
                  <PlaceholderImageContainer key={`local-${i}`}>
                    <FileOutlined style={{ fontSize: 32 }} />
                  </PlaceholderImageContainer>
                );
              }
              return <FileCard key={`local-${i}`} file={file} />;
            })}
          </FileListContainer>
        )}

        {/* 主文本气泡 */}
        {hasText && (
          <MessageBubble
            text={text}
            isUser={isUser}
            isStreaming={isStreaming}
          />
        )}

        {/* 助手消息图片 */}
        {!isUser && images.length > 0 && (
          <ImageListContainer>
            {images.map((img, i) => {
              const src = imageSrc(img);
              if (!src) return null;
              return (
                <ImagePreviewCard
                  key={`content-${i}`}
                  src={src}
                  fileName="image"
                  base64={img.data}
                  mimeType={img.mimeType}
                  onPreview={() =>
                    setLightboxImg({
                      src,
                      fileName: 'image',
                      base64: img.data,
                      mimeType: img.mimeType,
                    })
                  }
                />
              );
            })}
          </ImageListContainer>
        )}

        {/* 助手文件附件 */}
        {!isUser && attachedFiles.length > 0 && (
          <FileListContainer>
            {attachedFiles.map((file, i) => {
              const isImage = file.mimeType.startsWith('image/');
              if (isImage && images.length > 0) return null;
              if (isImage && file.preview) {
                return (
                  <ImagePreviewCard
                    key={`local-${i}`}
                    src={file.preview}
                    fileName={file.fileName}
                    filePath={file.filePath}
                    mimeType={file.mimeType}
                    onPreview={() =>
                      setLightboxImg({
                        src: file.preview!,
                        fileName: file.fileName,
                        filePath: file.filePath,
                        mimeType: file.mimeType,
                      })
                    }
                  />
                );
              }
              if (isImage && !file.preview) {
                return (
                  <PlaceholderImageContainer key={`local-${i}`}>
                    <FileOutlined style={{ fontSize: 32 }} />
                  </PlaceholderImageContainer>
                );
              }
              return <FileCard key={`local-${i}`} file={file} />;
            })}
          </FileListContainer>
        )}

        {/* 用户消息悬浮时间戳 */}
        {isUser && message.timestamp && (
          <HoverBar>
            <TimestampText>{formatTimestamp(message.timestamp)}</TimestampText>
          </HoverBar>
        )}

        {/* 助手消息悬浮操作栏 */}
        {!isUser && (hasText || assistantImageCopyTarget) && (
          <AssistantHoverBar
            text={text}
            timestamp={message.timestamp}
            imageCopyTarget={assistantImageCopyTarget}
          />
        )}
      </ContentContainer>

      {/* 图片灯箱 */}
      {lightboxImg && (
        <ImageLightbox
          src={lightboxImg.src}
          fileName={lightboxImg.fileName}
          filePath={lightboxImg.filePath}
          base64={lightboxImg.base64}
          mimeType={lightboxImg.mimeType}
          onClose={() => setLightboxImg(null)}
        />
      )}
    </MessageRow>
  );
});

/* 格式化持续时间 */
function formatDuration(durationMs?: number): string | null {
  if (!durationMs || !Number.isFinite(durationMs)) return null;
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(1)}s`;
}

/* 工具状态栏 */
function ToolStatusBar({
  tools,
}: {
  tools: Array<{
    id?: string;
    toolCallId?: string;
    name: string;
    status: 'running' | 'completed' | 'error';
    durationMs?: number;
    summary?: string;
  }>;
}) {
  return (
    <ToolStatusBarContainer>
      {tools.map((tool) => {
        const duration = formatDuration(tool.durationMs);
        const isRunning = tool.status === 'running';
        const isError = tool.status === 'error';
        return (
          <ToolStatusItem
            key={tool.toolCallId || tool.id || tool.name}
            $status={tool.status}
          >
            {isRunning && (
              <LoadingOutlined
                style={{
                  fontSize: 14,
                  color: 'hsl(var(--primary))',
                  flexShrink: 0,
                }}
              />
            )}
            {!isRunning && !isError && (
              <CheckCircleOutlined
                style={{
                  fontSize: 14,
                  color: 'hsl(var(--success))',
                  flexShrink: 0,
                }}
              />
            )}
            {isError && (
              <ExclamationCircleOutlined
                style={{
                  fontSize: 14,
                  color: 'hsl(var(--destructive))',
                  flexShrink: 0,
                }}
              />
            )}
            <ToolOutlined
              style={{ fontSize: 12, flexShrink: 0, opacity: 0.6 }}
            />
            <span
              style={{
                fontFamily: 'ui-monospace, monospace',
                fontSize: 12,
                fontWeight: 500,
              }}
            >
              {tool.name}
            </span>
            {duration && (
              <span style={{ fontSize: 11, opacity: 0.6 }}>
                {tool.summary ? `(${duration})` : duration}
              </span>
            )}
            {tool.summary && (
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontSize: 11,
                  opacity: 0.7,
                }}
              >
                {tool.summary}
              </span>
            )}
          </ToolStatusItem>
        );
      })}
    </ToolStatusBarContainer>
  );
}

/* 助手消息悬浮操作栏 */
function AssistantHoverBar({
  text,
  timestamp,
  imageCopyTarget,
}: {
  text: string;
  timestamp?: number;
  imageCopyTarget?: ImageCopyTarget | null;
}) {
  const [copied, setCopied] = useState(false);
  const [imageCopied, setImageCopied] = useState(false);
  const hasText = text.trim().length > 0;

  /* 复制文本内容到剪贴板 */
  const copyContent = useCallback(() => {
    if (!hasText) return;
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [hasText, text]);

  /* 复制图片内容到剪贴板 */
  const copyImage = useCallback(async () => {
    if (!imageCopyTarget) return;
    const ok = await copyImageToClipboard(imageCopyTarget);
    if (!ok) {
      antdMessage.warning('当前环境不支持复制该图片');
      return;
    }
    setImageCopied(true);
    antdMessage.success('图片已复制');
    setTimeout(() => setImageCopied(false), 2000);
  }, [imageCopyTarget]);

  return (
    <HoverBar>
      <TimestampText>
        {timestamp ? formatTimestamp(timestamp) : ''}
      </TimestampText>
      {hasText && (
        <CopyButton onClick={copyContent} title="复制文本">
          {copied ? (
            <CheckOutlined
              style={{ fontSize: 12, color: 'hsl(var(--success))' }}
            />
          ) : (
            <CopyOutlined style={{ fontSize: 12 }} />
          )}
        </CopyButton>
      )}
      {imageCopyTarget && (
        <CopyButton onClick={() => void copyImage()} title="复制图片">
          {imageCopied ? (
            <CheckOutlined
              style={{ fontSize: 12, color: 'hsl(var(--success))' }}
            />
          ) : (
            <CopyOutlined style={{ fontSize: 12 }} />
          )}
        </CopyButton>
      )}
    </HoverBar>
  );
}

/* 消息气泡组件 */
function MessageBubble({
  text,
  isUser,
  isStreaming,
}: {
  text: string;
  isUser: boolean;
  isStreaming: boolean;
}) {
  return (
    <MessageBubbleContainer $isUser={isUser}>
      {isUser ? (
        <UserText>{text}</UserText>
      ) : (
        <MarkdownContainer>
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[
              [
                rehypeKatex,
                { strict: false, throwOnError: false, output: 'html' },
              ],
            ]}
            components={{
              code({ className, children, ...props }) {
                const match = /language-(\w+)/.exec(className || '');
                const isInline =
                  !match && !className && !String(children).includes('\n');
                if (isInline) {
                  return (
                    <code
                      style={{
                        backgroundColor: 'hsl(var(--background) / 0.5)',
                        padding: '0.125rem 0.375rem',
                        borderRadius: '0.25rem',
                        fontSize: '0.875rem',
                        fontFamily: 'ui-monospace, monospace',
                        wordBreak: 'break-all',
                      }}
                      {...props}
                    >
                      {children}
                    </code>
                  );
                }
                return (
                  <pre
                    style={{
                      backgroundColor: 'hsl(var(--background) / 0.5)',
                      borderRadius: '0.5rem',
                      padding: '1rem',
                      overflowX: 'auto',
                      margin: '0.5rem 0',
                    }}
                  >
                    <code
                      style={{
                        fontSize: '0.875rem',
                        fontFamily: 'ui-monospace, monospace',
                      }}
                      className={className}
                      {...props}
                    >
                      {children}
                    </code>
                  </pre>
                );
              },
              a({ href, children }) {
                return (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'hsl(var(--primary))' }}
                  >
                    {children}
                  </a>
                );
              },
            }}
          >
            {normalizeLatexDelimiters(text)}
          </ReactMarkdown>
          {isStreaming && <StreamingCursor />}
        </MarkdownContainer>
      )}
    </MessageBubbleContainer>
  );
}

/* 思考过程折叠块 */
function ThinkingBlock({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <ThinkingBlockContainer>
      <ThinkingBlockHeader onClick={() => setExpanded(!expanded)}>
        {expanded ? (
          <DownOutlined style={{ fontSize: 14 }} />
        ) : (
          <RightOutlined style={{ fontSize: 14 }} />
        )}
        <span style={{ fontWeight: 500 }}>Thinking</span>
      </ThinkingBlockHeader>
      {expanded && (
        <ThinkingBlockContent>
          <MarkdownContainer style={{ opacity: 0.75 }}>
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[
                [
                  rehypeKatex,
                  { strict: false, throwOnError: false, output: 'html' },
                ],
              ]}
            >
              {normalizeLatexDelimiters(content)}
            </ReactMarkdown>
          </MarkdownContainer>
        </ThinkingBlockContent>
      )}
    </ThinkingBlockContainer>
  );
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

/* 文件卡片 */
function FileCard({ file }: { file: AttachedFileMeta }) {
  /* 打开文件所在目录 */
  const handleOpen = useCallback(() => {
    if (file.filePath) {
      invokeIpc('shell:openPath', file.filePath);
    }
  }, [file.filePath]);

  return (
    <FileCardContainer
      $clickable={!!file.filePath}
      onClick={handleOpen}
      title={file.filePath ? 'Open file' : undefined}
    >
      <FileIcon
        mimeType={file.mimeType}
        className="text-[20px] shrink-0"
        style={{ color: 'hsl(var(--muted-foreground))' }}
      />
      <FileInfoContainer>
        <FileNameText>{file.fileName}</FileNameText>
        <FileSizeText>
          {file.fileSize > 0 ? formatFileSize(file.fileSize) : 'File'}
        </FileSizeText>
      </FileInfoContainer>
    </FileCardContainer>
  );
}

/* 图片缩略图（用户消息） */
function ImageThumbnail({
  src,
  fileName,
  filePath,
  base64,
  mimeType,
  onPreview,
}: {
  src: string;
  fileName: string;
  filePath?: string;
  base64?: string;
  mimeType?: string;
  onPreview: () => void;
}) {
  void filePath;
  void base64;
  void mimeType;
  return (
    <ImageThumbnailContainer onClick={onPreview}>
      <img src={src} alt={fileName} />
      <ImageHoverOverlay>
        <ZoomInOutlined
          style={{
            fontSize: 24,
            color: 'white',
            filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))',
          }}
        />
      </ImageHoverOverlay>
    </ImageThumbnailContainer>
  );
}

/* 图片预览卡片（助手消息） */
function ImagePreviewCard({
  src,
  fileName,
  filePath,
  base64,
  mimeType,
  onPreview,
}: {
  src: string;
  fileName: string;
  filePath?: string;
  base64?: string;
  mimeType?: string;
  onPreview: () => void;
}) {
  void filePath;
  void base64;
  void mimeType;
  return (
    <ImagePreviewCardContainer onClick={onPreview}>
      <img src={src} alt={fileName} />
      <ImageHoverOverlay>
        <ZoomInOutlined
          style={{
            fontSize: 24,
            color: 'white',
            filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))',
          }}
        />
      </ImageHoverOverlay>
    </ImagePreviewCardContainer>
  );
}

/* 图片灯箱 */
function ImageLightbox({
  src,
  fileName,
  filePath,
  base64,
  mimeType,
  onClose,
}: {
  src: string;
  fileName: string;
  filePath?: string;
  base64?: string;
  mimeType?: string;
  onClose: () => void;
}) {
  void src;
  void base64;
  void mimeType;
  void fileName;

  /* ESC关闭灯箱 */
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  /* 在文件夹中显示 */
  const handleShowInFolder = useCallback(() => {
    if (filePath) {
      invokeIpc('shell:showItemInFolder', filePath);
    }
  }, [filePath]);

  return createPortal(
    <ImageLightboxContainer onClick={onClose}>
      <ImageLightboxContent onClick={(e) => e.stopPropagation()}>
        <img src={src} alt={fileName} />

        {/* 图片操作按钮 */}
        <LightboxButtonContainer>
          {filePath && (
            <LightboxButton onClick={handleShowInFolder} title="在文件夹中显示">
              <FolderOpenOutlined style={{ fontSize: 16 }} />
            </LightboxButton>
          )}
          <LightboxButton onClick={onClose} title="关闭">
            <CloseOutlined style={{ fontSize: 16 }} />
          </LightboxButton>
        </LightboxButtonContainer>
      </ImageLightboxContent>
    </ImageLightboxContainer>,
    document.body,
  );
}

/* 工具卡片 */
function ToolCard({ name, input }: { name: string; input: unknown }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <ToolCardContainer>
      <ToolCardHeader onClick={() => setExpanded(!expanded)}>
        <CheckCircleOutlined
          style={{ fontSize: 14, color: 'hsl(var(--success))', flexShrink: 0 }}
        />
        <ToolOutlined style={{ fontSize: 12, flexShrink: 0, opacity: 0.6 }} />
        <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>
          {name}
        </span>
        {expanded ? (
          <DownOutlined style={{ fontSize: 12, marginLeft: 'auto' }} />
        ) : (
          <RightOutlined style={{ fontSize: 12, marginLeft: 'auto' }} />
        )}
      </ToolCardHeader>
      {expanded && input != null && (
        <ToolCardContent>
          {typeof input === 'string'
            ? input
            : (JSON.stringify(input, null, 2) as string)}
        </ToolCardContent>
      )}
    </ToolCardContainer>
  );
}

/* 工具调用隐藏时的紧凑摘要徽章 */
function ToolSummaryBadge({ count }: { count: number }) {
  return (
    <ToolSummaryBadgeContainer>
      <ToolOutlined style={{ fontSize: 11 }} />
      <span>{count} 个工具调用</span>
    </ToolSummaryBadgeContainer>
  );
}

/* 思考过程隐藏时的紧凑摘要徽章 */
function ThinkingSummaryBadge() {
  return (
    <ThinkingSummaryBadgeContainer>
      <ThunderboltOutlined style={{ fontSize: 11 }} />
      <span>思考过程</span>
    </ThinkingSummaryBadgeContainer>
  );
}
