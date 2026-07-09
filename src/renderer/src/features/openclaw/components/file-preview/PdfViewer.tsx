/**
 * PDF 查看器
 * 使用 Chromium 内置 PDF 查看器通过 Blob URL 展示 PDF 文件
 */
import { useEffect, useMemo, useState } from 'react';
import { LoadingOutlined, FileOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { readBinaryFile } from '../../lib/api-client';

/* PDF 加载状态 */
type PdfLoadState =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

/* PDF 查看器容器 */
const PdfContainer = styled.div`
  width: 100%;
  min-height: 480px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid ${Color.BorderPrimary};
  background: ${Color.BackgroundSecondary};
`;

/* PDF 内嵌框架 */
const PdfFrame = styled.iframe`
  display: block;
  width: 100%;
  min-height: 480px;
  border: none;
`;

/* 状态提示 */
const StateHint = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 240px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
  text-align: center;
`;

/* PdfViewer 属性 */
interface PdfViewerProps {
  /* PDF 文件路径 */
  filePath: string;
  /* 文件名称 */
  fileName?: string;
}

/* PDF 查看器组件 */
export function PdfViewer({ filePath, fileName }: PdfViewerProps) {
  /* PDF 加载状态 */
  const [pdfState, setPdfState] = useState<PdfLoadState>({ status: 'loading' });

  /* 读取 PDF 二进制数据并创建 Blob URL */
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    setPdfState({ status: 'loading' });

    void readBinaryFile(filePath)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok || !result.data) {
          setPdfState({ status: 'error', message: 'PDF 文件读取失败' });
          return;
        }
        const nextObjectUrl = URL.createObjectURL(
          new Blob([new Uint8Array(result.data)], { type: 'application/pdf' }),
        );
        if (cancelled) {
          URL.revokeObjectURL(nextObjectUrl);
          return;
        }
        objectUrl = nextObjectUrl;
        setPdfState({ status: 'ready', url: nextObjectUrl });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setPdfState({ status: 'error', message });
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filePath]);

  /* 错误消息 */
  const errorMessage = useMemo(() => {
    if (pdfState.status !== 'error') return '';
    return pdfState.message;
  }, [pdfState]);

  /* 加载中 */
  if (pdfState.status === 'loading') {
    return (
      <StateHint>
        <LoadingOutlined style={{ fontSize: 24 }} />
        <span>正在加载 PDF...</span>
      </StateHint>
    );
  }

  /* 加载失败 */
  if (pdfState.status === 'error') {
    return (
      <StateHint>
        <FileOutlined style={{ fontSize: 24 }} />
        <span>{errorMessage}</span>
      </StateHint>
    );
  }

  return (
    <PdfContainer>
      <PdfFrame
        title={fileName || 'PDF 预览'}
        src={pdfState.url}
        referrerPolicy="no-referrer"
      />
    </PdfContainer>
  );
}
