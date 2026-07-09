// info 简化的代码查看器 — 用于展示 span 的 inputs / outputs / raw JSON 数据
// info 对齐 cherry-studio CodeViewer 的最小子集（去掉了 shiki 语法高亮、行号、expanded 等高级特性）
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Typography } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

const Wrapper = styled.div`
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: 12px;
  background: ${Color.BackgroundSecondary};
  border-radius: 6px;
`;

const Pre = styled.pre`
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace;
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  color: ${Color.TextColor};
`;

export interface SpanCodeViewerProps {
  // info 展示内容（已格式化为字符串）
  value: string;
  // info 内容语言类型（json / text）
  language?: 'json' | 'text';
}

// info SpanCodeViewer — 用 pre + Typography 简单展示 JSON / 文本内容
export const SpanCodeViewer: React.FC<SpanCodeViewerProps> = ({ value, language = 'text' }) => {
  const displayValue = useMemo(() => {
    if (!value) return '';
    // info JSON 内容尝试再次美化（cherry-studio 行为：传入已是格式化字符串）
    if (language === 'json') {
      try {
        return JSON.stringify(JSON.parse(value), null, 2);
      } catch {
        return value;
      }
    }
    return value;
  }, [value, language]);

  if (!displayValue) {
    return (
      <Wrapper>
        <Typography.Text type="secondary" style={{ fontSize: FontSize.Small }}>
          （无数据）
        </Typography.Text>
      </Wrapper>
    );
  }

  return (
    <Wrapper>
      <Pre>
        <code>{displayValue}</code>
      </Pre>
    </Wrapper>
  );
};

export default SpanCodeViewer;
