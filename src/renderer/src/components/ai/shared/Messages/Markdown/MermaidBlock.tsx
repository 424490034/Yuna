// info MermaidBlock - Mermaid 图表渲染组件
// info 使用 @ant-design/x 的 Mermaid 组件渲染，内置缩放/下载/复制操作
import { useMemo } from 'react';
import styled from 'styled-components';
import { Mermaid } from '@ant-design/x';
import type { MermaidConfig } from 'mermaid';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

// info MermaidBlock Props
interface MermaidBlockProps {
  /** 代码块内容（mermaid 图表语法） */
  content: string;
  /** 流式状态 - loading 时显示骨架屏 */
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

// info Mermaid 配置（securityLevel: 'loose' 允许点击事件等交互）
const MERMAID_CONFIG: MermaidConfig = {
  securityLevel: 'loose',
  theme: 'default',
};

// info Mermaid 操作栏配置（启用缩放/下载/复制）
const MERMAID_ACTIONS = {
  enableZoom: true,
  enableDownload: true,
  enableCopy: true,
};

// info MermaidBlock 组件 - 渲染 mermaid 图表
export function MermaidBlock(props: MermaidBlockProps): JSX.Element | null {
  const { content, streamStatus } = props;

  // info Mermaid 配置（使用 useMemo 保持引用稳定）
  const config = useMemo<MermaidConfig>(() => MERMAID_CONFIG, []);

  // info Mermaid 操作栏配置（使用 useMemo 保持引用稳定）
  const actions = useMemo(() => MERMAID_ACTIONS, []);

  // info 流式未完成 -> 显示加载中
  if (streamStatus === 'loading') {
    return <LoadingPlaceholder>正在生成图表…</LoadingPlaceholder>;
  }

  // info 使用 @ant-design/x Mermaid 组件渲染
  return (
    <Mermaid config={config} actions={actions}>
      {content}
    </Mermaid>
  );
}
