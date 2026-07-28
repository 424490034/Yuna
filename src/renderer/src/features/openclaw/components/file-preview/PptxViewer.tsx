/**
 * PPTX 查看器
 * 使用 pptxviewjs 库渲染 PowerPoint 演示文稿
 */
import { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

/* PPTX 查看器容器 */
const PptxContainer = styled.div`
  padding: 16px;
  overflow: auto;
  height: 100%;
  background: ${Color.BackgroundSecondary};
  border-radius: 8px;
  border: 1px solid ${Color.BorderPrimary};
`;

/* PptxViewer 属性 */
interface PptxViewerProps {
  /* PPTX 文件二进制数据 */
  data: ArrayBuffer;
  /* 文件名称 */
  fileName: string;
}

/* PPTX 查看器组件 */
export function PptxViewer({ data, fileName: _fileName }: PptxViewerProps) {
  /* 渲染容器引用 */
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const renderPptx = async () => {
      try {
        const PptxViewerModule = await import('pptxviewjs');
        const pptxViewer = new (PptxViewerModule.default as unknown as new (data: ArrayBuffer) => { getSlideCount(): number; renderSlide(canvas: HTMLCanvasElement, index: number): Promise<void> })(data);
        const slides = pptxViewer.getSlideCount();
        const container = containerRef.current!;
        container.innerHTML = '';

        for (let i = 0; i < slides; i++) {
          const slideLabel = document.createElement('div');
          slideLabel.textContent = `幻灯片 ${i + 1} / ${slides}`;
          slideLabel.style.cssText = 'font-size: 0.75rem; color: #888; text-align: center; margin-bottom: 4px;';
          container.appendChild(slideLabel);

          const canvas = document.createElement('canvas');
          canvas.style.cssText = 'width: 100%; max-width: 960px; margin-bottom: 16px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); border-radius: 4px; display: block;';
          container.appendChild(canvas);

          await pptxViewer.renderSlide(canvas, i);
        }
      } catch (err) {
        const container = containerRef.current;
        if (container) {
          container.innerHTML = `<div style="padding: 24px; color: #ff4d4f;">PPTX 渲染失败: ${err instanceof Error ? err.message : '未知错误'}</div>`;
        }
      }
    };

    renderPptx();
  }, [data]);

  return <PptxContainer ref={containerRef} />;
}