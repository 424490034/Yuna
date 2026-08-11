/**
 * 文件预览主体
 * 负责从工具 payload 或沙箱文件 API 读取并渲染文件内容
 */
import { useEffect, useMemo, useState } from 'react';
import { FileOutlined, LoadingOutlined } from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styled from 'styled-components';
import { readBinaryFile, readTextFile } from '../../lib/api-client';
import type { FilePreviewTarget, ArtifactTab } from '../../stores/artifact-panel';
import { DiffView } from './DiffView';
import { DocxViewer } from './DocxViewer';
import { PptxViewer } from './PptxViewer';

/* 文本加载状态 */
type TextLoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; content: string }
  | { status: 'tooLarge'; size?: number }
  | { status: 'binary' }
  | { status: 'outsideSandbox' }
  | { status: 'error'; message: string };

/* 图片加载状态 */
type ImageLoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'tooLarge'; size?: number }
  | { status: 'outsideSandbox' }
  | { status: 'error'; message: string };

/* Office 文档加载状态 */
type OfficeLoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: ArrayBuffer }
  | { status: 'error'; message: string };

/* 主体属性 */
interface FilePreviewBodyProps {
  /* 文件预览目标 */
  file: FilePreviewTarget;
  /* 当前标签页 */
  tab: ArtifactTab;
  /* 是否可显示 diff */
  canShowDiff: boolean;
}

/* 内容区域 */
const BodyShell = styled.div`
  min-height: 100%;
`;

/* Markdown 预览区 */
const MarkdownContent = styled.div`
  font-size: 0.8125rem;
  line-height: 1.6;
  color: hsl(var(--foreground));

  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    margin: 0.75rem 0 0.375rem;
    font-weight: 600;
  }

  p {
    margin: 0.375rem 0;
  }

  pre {
    background: hsl(var(--muted) / 0.4);
    border-radius: 0.375rem;
    padding: 0.75rem;
    overflow-x: auto;
    font-size: 0.75rem;
  }

  code {
    font-size: 0.75rem;
    background: hsl(var(--muted) / 0.3);
    padding: 0.125rem 0.25rem;
    border-radius: 0.25rem;
  }

  pre code {
    background: none;
    padding: 0;
  }
`;

/* HTML 安全预览容器 */
const HtmlPreviewShell = styled.div`
  width: 100%;
  min-height: 24rem;
  border-radius: 0.5rem;
  overflow: hidden;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--background));
`;

/* HTML 预览 iframe */
const HtmlPreviewFrame = styled.iframe`
  display: block;
  width: 100%;
  min-height: 24rem;
  border: none;
  background: white;
`;

/* 源码预格式 */
const SourcePre = styled.pre`
  margin: 0;
  padding: 0.75rem;
  background: hsl(var(--muted) / 0.2);
  border-radius: 0.375rem;
  font-size: 0.75rem;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  color: hsl(var(--foreground));
`;

/* 图片预览 */
const ImagePreview = styled.img`
  display: block;
  max-width: 100%;
  max-height: calc(var(--ocw-h) * 0.7);
  margin: 0 auto;
  object-fit: contain;
`;

/* 状态提示 */
const StateHint = styled.div`
  display: flex;
  min-height: 16rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
  text-align: center;
`;

/* 判断是否为 Markdown 文件 */
function isMarkdownFile(ext: string): boolean {
  return ['.md', '.markdown'].includes(ext.toLowerCase());
}

/* 判断是否为 HTML 文件 */
function isHtmlFile(ext: string): boolean {
  return ['.html', '.htm'].includes(ext.toLowerCase());
}

/* 获取 payload 中可展示的文本内容 */
function getInlineContent(file: FilePreviewTarget): string | null {
  if (file.fullContent != null) return file.fullContent;
  if (file.edits?.length) {
    return file.edits
      .map((op) => `--- 旧内容 ---\n${op.old}\n\n--- 新内容 ---\n${op.new}`)
      .join('\n\n');
  }
  return null;
}

/* 获取文本加载错误提示 */
function getTextErrorMessage(state: TextLoadState): string {
  if (state.status === 'tooLarge') return `文件过大，无法行内预览${state.size ? `（${state.size} 字节）` : ''}`;
  if (state.status === 'binary') return '二进制文件不支持文本预览';
  if (state.status === 'outsideSandbox') return '文件不在允许访问的 OpenClaw 沙箱目录内';
  if (state.status === 'error') return `文件读取失败：${state.message}`;
  return '无法预览此文件';
}

/* 获取图片加载错误提示 */
function getImageErrorMessage(state: ImageLoadState): string {
  if (state.status === 'tooLarge') return `图片过大，无法行内预览${state.size ? `（${state.size} 字节）` : ''}`;
  if (state.status === 'outsideSandbox') return '图片不在允许访问的 OpenClaw 沙箱目录内';
  if (state.status === 'error') return `图片读取失败：${state.message}`;
  return '无法预览此图片';
}

/* 文件预览主体组件 */
export function FilePreviewBody({ file, tab, canShowDiff }: FilePreviewBodyProps) {
  /* payload 内联内容 */
  const inlineContent = useMemo(() => getInlineContent(file), [file]);
  /* 文本内容状态 */
  const [textState, setTextState] = useState<TextLoadState>({ status: 'idle' });
  /* 图片内容状态 */
  const [imageState, setImageState] = useState<ImageLoadState>({ status: 'idle' });
  /* Office 文档加载状态 */
  const [officeState, setOfficeState] = useState<OfficeLoadState>({ status: 'idle' });
  /* 是否为图片文件 */
  const isImage = file.contentType === 'snapshot';
  /* 是否为 Office 文档 */
  const isOfficeDocument = file.ext === '.docx' || file.ext === '.pptx';

  useEffect(() => {
    if (tab === 'changes' || isImage || isOfficeDocument || inlineContent != null) {
      setTextState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setTextState({ status: 'loading' });
    void readTextFile(file.filePath)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          if (result.error === 'tooLarge') {
            setTextState({ status: 'tooLarge', size: result.size });
            return;
          }
          if (result.error === 'binary') {
            setTextState({ status: 'binary' });
            return;
          }
          if (result.error === 'outsideSandbox') {
            setTextState({ status: 'outsideSandbox' });
            return;
          }
          setTextState({ status: 'error', message: String(result.error ?? 'unknown') });
          return;
        }
        setTextState({ status: 'ready', content: result.content ?? '' });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setTextState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [file.filePath, inlineContent, isImage, isOfficeDocument, tab]);

  useEffect(() => {
    if (!isImage || tab === 'changes') {
      setImageState({ status: 'idle' });
      return undefined;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setImageState({ status: 'loading' });
    void readBinaryFile(file.filePath)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok || !result.data) {
          if (result.error === 'tooLarge') {
            setImageState({ status: 'tooLarge', size: result.size });
            return;
          }
          if (result.error === 'outsideSandbox') {
            setImageState({ status: 'outsideSandbox' });
            return;
          }
          setImageState({ status: 'error', message: String(result.error ?? 'unknown') });
          return;
        }
        const nextObjectUrl = URL.createObjectURL(new Blob([new Uint8Array(result.data)], { type: result.mimeType || file.mimeType }));
        if (cancelled) {
          URL.revokeObjectURL(nextObjectUrl);
          return;
        }
        objectUrl = nextObjectUrl;
        setImageState({ status: 'ready', url: nextObjectUrl });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setImageState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.filePath, file.mimeType, isImage, tab]);

  useEffect(() => {
    if (tab === 'changes' || !isOfficeDocument) {
      setOfficeState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setOfficeState({ status: 'loading' });
    void readBinaryFile(file.filePath)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok || !result.data) {
          setOfficeState({ status: 'error', message: String(result.error ?? '读取失败') });
          return;
        }
        setOfficeState({ status: 'ready', data: result.data.buffer as ArrayBuffer });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setOfficeState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [file.filePath, isOfficeDocument, tab]);

  if (tab === 'changes' && canShowDiff) {
    return <DiffView fullContent={file.fullContent} edits={file.edits} baseline={file.baseline} action={file.action} />;
  }

  if (isImage) {
    if (imageState.status === 'loading' || imageState.status === 'idle') {
      return <StateHint><LoadingOutlined /><span>正在读取图片...</span></StateHint>;
    }
    if (imageState.status !== 'ready') {
      return <StateHint><FileOutlined /><span>{getImageErrorMessage(imageState)}</span></StateHint>;
    }
    return <ImagePreview src={imageState.url} alt={file.fileName} />;
  }

  /* Office 文档渲染 */
  if (isOfficeDocument) {
    if (officeState.status === 'loading' || officeState.status === 'idle') {
      return <StateHint><LoadingOutlined /><span>正在读取文档...</span></StateHint>;
    }
    if (officeState.status !== 'ready') {
      return <StateHint><FileOutlined /><span>{officeState.status === 'error' ? officeState.message : '无法预览此文档'}</span></StateHint>;
    }
    if (file.ext === '.docx') {
      return <DocxViewer data={officeState.data} fileName={file.fileName} />;
    }
    if (file.ext === '.pptx') {
      return <PptxViewer data={officeState.data} fileName={file.fileName} />;
    }
  }

  const content = inlineContent ?? (textState.status === 'ready' ? textState.content : null);
  if (content == null) {
    if (textState.status === 'loading' || textState.status === 'idle') {
      return <StateHint><LoadingOutlined /><span>正在读取文件...</span></StateHint>;
    }
    return <StateHint><FileOutlined /><span>{getTextErrorMessage(textState)}</span></StateHint>;
  }

  if (tab === 'preview' && isHtmlFile(file.ext)) {
    return <HtmlPreviewShell><HtmlPreviewFrame title={file.fileName} srcDoc={content} sandbox="" referrerPolicy="no-referrer" /></HtmlPreviewShell>;
  }

  if (tab === 'preview' && isMarkdownFile(file.ext)) {
    return <MarkdownContent><ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown></MarkdownContent>;
  }

  return <BodyShell><SourcePre>{content}</SourcePre></BodyShell>;
}
