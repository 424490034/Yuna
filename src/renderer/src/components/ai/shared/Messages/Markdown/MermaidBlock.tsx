// info MermaidBlock — Mermaid 图表渲染组件
// info 处理 ```mermaid 代码块，使用 mermaid 库将图表语法渲染为 SVG
import React, { useEffect, useRef, useState, useCallback, useId } from 'react';
import styled from 'styled-components';
import mermaid from 'mermaid';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

// info MermaidBlock Props
interface MermaidBlockProps {
  /** 代码块内容（mermaid 图表语法） */
  content: string;
  /** 流式状态 — loading 时显示骨架屏 */
  streamStatus: 'loading' | 'done';
}

// info 加载中占位容器
const LoadingPlaceholder = styled.div`
  margin: 8px 0;
  padding: 20px;
  background: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.BorderColor};
  border-radius: 8px;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

// info SVG 渲染容器
const SvgContainer = styled.div`
  margin: 8px 0;
  padding: 12px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderColor};
  border-radius: 8px;
  overflow-x: auto;

  /* mermaid 渲染的 SVG 默认居中 */
  & svg {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 0 auto;
  }
`;

// info 错误提示
const ErrorMessage = styled.div`
  margin: 8px 0;
  padding: 8px 12px;
  background: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.Error};
  border-radius: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.Error};
  white-space: pre-wrap;
  font-family: 'Cascadia Code', 'Fira Code', monospace;
`;

// info 初始化 mermaid（全局只执行一次）
let mermaidInitialized = false;

function ensureMermaidInitialized(): void {
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      theme: 'default',
    });
    mermaidInitialized = true;
  }
}

// info MermaidBlock 组件 — 渲染 mermaid 图表
export function MermaidBlock(props: MermaidBlockProps): JSX.Element | null {
  const { content, streamStatus } = props;

  /** 是否已卸载（用于跳过卸载后的 setState） */
  const disposedRef = useRef(false);
  /** 容器 ref，用于 mermaid.run() 模式（当前用 render，保留 ref 备用） */
  const containerRef = useRef<HTMLDivElement>(null);
  /** 渲染后的 SVG HTML */
  const [svgHtml, setSvgHtml] = useState<string | null>(null);
  /** 渲染错误信息 */
  const [error, setError] = useState<string | null>(null);
  /** 是否正在渲染 */
  const [rendering, setRendering] = useState(false);

  // info 每个实例唯一 ID（避免 mermaid 内部 ID 冲突）
  const uniqueId = useId();
  const diagramId = `mermaid-${uniqueId.replace(/[:\s]/g, '-')}`;

  // info 渲染 mermaid 图表
  const doRender = useCallback(async () => {
    if (!content.trim()) return;

    // info 流式未完成时不渲染（内容可能不完整）
    if (streamStatus === 'loading') {
      setSvgHtml(null);
      setError(null);
      return;
    }

    setRendering(true);
    setError(null);

    try {
      ensureMermaidInitialized();
      const { svg } = await mermaid.render(diagramId, content);

      // info 组件已卸载，跳过 setState（防止泄漏）
      if (disposedRef.current) return;

      setSvgHtml(svg);
    } catch (err) {
      if (disposedRef.current) return;

      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setSvgHtml(null);
    } finally {
      if (!disposedRef.current) {
        setRendering(false);
      }
    }
  }, [content, streamStatus, diagramId]);

  // info 内容或流状态变化时重新渲染
  useEffect(() => {
    void doRender();
  }, [doRender]);

  // info 卸载标记 + 清理
  useEffect(() => {
    disposedRef.current = false;

    return () => {
      disposedRef.current = true;
    };
  }, []);

  // info 流式未完成 → 显示加载中
  if (streamStatus === 'loading') {
    return <LoadingPlaceholder>正在生成图表…</LoadingPlaceholder>;
  }

  // info 渲染中 → 显示加载中
  if (rendering) {
    return <LoadingPlaceholder>渲染图表中…</LoadingPlaceholder>;
  }

  // info 渲染出错 → 错误提示 + 源码降级
  if (error) {
    return (
      <div>
        <ErrorMessage>{error}</ErrorMessage>
        <pre style={{ margin: 0, padding: '8px 12px', fontSize: FontSize.Small, whiteSpace: 'pre-wrap' }}>
          {content}
        </pre>
      </div>
    );
  }

  // info 渲染成功 → 显示 SVG
  if (svgHtml) {
    return (
      <SvgContainer
        ref={containerRef}
        dangerouslySetInnerHTML={{ __html: svgHtml }}
      />
    );
  }

  // info 兜底：空状态
  return null;
}