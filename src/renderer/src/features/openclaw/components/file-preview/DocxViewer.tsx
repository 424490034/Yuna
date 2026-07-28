/**
 * DOCX 查看器
 * 使用 docx-preview 库渲染 Word 文档
 */
import { useEffect, useRef } from 'react';
import { renderAsync } from 'docx-preview';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

/* DOCX 查看器容器 */
const DocxContainer = styled.div`
  padding: 16px;
  overflow: auto;
  height: 100%;
  background: ${Color.BackgroundSecondary};
  border-radius: 8px;
  border: 1px solid ${Color.BorderPrimary};

  .docx-viewer {
    background: ${Color.Background};
    padding: 24px;
    border-radius: 4px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }
`;

/* DocxViewer 属性 */
interface DocxViewerProps {
  /* DOCX 文件二进制数据 */
  data: ArrayBuffer;
  /* 文件名称 */
  fileName: string;
}

/* DOCX 查看器组件 */
export function DocxViewer({ data, fileName }: DocxViewerProps) {
  /* 渲染容器引用 */
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    renderAsync(data, containerRef.current, undefined, {
      className: 'docx-viewer',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
    }).catch((err: unknown) => {
      console.error(`DOCX 渲染失败: ${fileName}`, err);
    });
  }, [data, fileName]);

  return <DocxContainer ref={containerRef} />;
}