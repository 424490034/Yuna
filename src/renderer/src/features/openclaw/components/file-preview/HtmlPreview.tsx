/**
 * HTML 预览组件
 * 在沙盒 iframe 中安全渲染 HTML 内容
 */
import { useMemo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

/* HTML 预览容器 */
const HtmlContainer = styled.div`
  width: 100%;
  min-height: 320px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid ${Color.BorderPrimary};
  background: ${Color.BackgroundSecondary};
`;

/* 沙盒 iframe */
const HtmlFrame = styled.iframe`
  display: block;
  width: 100%;
  min-height: 320px;
  border: none;
  background: ${Color.White};
`;

/* HtmlPreview 属性 */
interface HtmlPreviewProps {
  /* HTML 文件路径（用于读取内容） */
  filePath?: string;
  /* HTML 文本内容（直接传入时优先使用） */
  content?: string;
}

/* 沙盒属性：允许脚本执行，禁止同源访问和导航 */
const SANDBOX_ATTRS = 'allow-scripts';

/* HTML 预览组件 */
export function HtmlPreview({ filePath, content }: HtmlPreviewProps) {
  /* 优先使用直接传入的内容 */
  const htmlContent = useMemo(() => {
    if (content) return content;
    return '';
  }, [content]);

  return (
    <HtmlContainer>
      <HtmlFrame
        title={filePath ? `预览: ${filePath}` : 'HTML 预览'}
        srcDoc={htmlContent}
        sandbox={SANDBOX_ATTRS}
        referrerPolicy="no-referrer"
      />
    </HtmlContainer>
  );
}
