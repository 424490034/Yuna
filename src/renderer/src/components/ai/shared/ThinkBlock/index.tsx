import { memo, useState, useCallback, useEffect } from 'react';
import { Think } from '@ant-design/x';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

// info ThinkBlock Props
export interface ThinkBlockProps {
  // info 思考内容文本
  content: string;
  // info 是否正在加载
  loading?: boolean;
}

// info 思考内容容器
const ThinkContent = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.EdgeWhiteAlpha82};
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 300px;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-track {
    background: transparent;
  }
  &::-webkit-scrollbar-thumb {
    background: ${Color.EdgeWhiteAlpha20};
    border-radius: 2px;
  }
`;

// info 思考过程展示组件（基于 antdx Think）
export const ThinkBlock = memo(function ThinkBlock(
  props: ThinkBlockProps,
): JSX.Element {
  const { content, loading = false } = props;

  // info 折叠状态
  const [expanded, setExpanded] = useState(false);

  // info 流式生成时自动展开，加载结束后保持用户当前状态不收起
  useEffect(() => {
    if (loading) {
      setExpanded(true);
    }
  }, [loading]);

  // info 切换折叠
  const handleExpand = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  return (
    <Think
      title="思考过程"
      loading={loading}
      blink={loading}
      expanded={expanded}
      onExpand={handleExpand}
      styles={{
        root: {
          background: Color.EdgeWhiteAlpha06,
          border: `1px solid ${Color.EdgeWhiteAlpha08}`,
          borderRadius: 8,
          padding: 8,
          fontSize: FontSize.XSmall,
          color: Color.EdgeWhiteAlpha55,
          maxWidth: '100%',
        },
      }}
    >
      <ThinkContent>{content}</ThinkContent>
    </Think>
  );
});
