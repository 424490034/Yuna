// info CompactBlock — 超长消息自动折叠组件
// info 当消息文本超过 maxLength 时，折叠显示 truncateLength 字符 + 展开按钮
// info 提升长消息阅读体验，避免页面被超长内容撑满

import React, { useState, useCallback, useMemo } from 'react';
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import type { CompactBlockProps } from './CompactBlock.types';
import * as S from './CompactBlock.styles';

/** 默认折叠阈值（字符数） */
const DEFAULT_MAX_LENGTH = 2000;

/** 默认截断保留字符数 */
const DEFAULT_TRUNCATE_LENGTH = 500;

/** 每行近似高度（px），用于估算折叠高度 */
const LINE_HEIGHT_PX = 22;

/** 最大折叠行数 */
const MAX_COLLAPSED_LINES = 8;

/**
 * CompactBlock — 超长消息自动折叠组件。
 * 当 text.length > maxLength 时，折叠显示 truncateLength 字符 + 渐变遮罩 + 展开按钮。
 * 短文本直接渲染子组件，无额外开销。
 */
export const CompactBlock: React.FC<CompactBlockProps> = ({
  text,
  maxLength = DEFAULT_MAX_LENGTH,
  truncateLength = DEFAULT_TRUNCATE_LENGTH,
  defaultExpanded = false,
  onExpandChange,
  children,
}) => {
  // info 是否展开
  const [expanded, setExpanded] = useState(defaultExpanded);

  // info 是否需要折叠
  const needsTruncation = useMemo(() => text.length > maxLength, [text, maxLength]);

  // info 折叠高度估算
  const truncateHeight = useMemo(
    () => Math.min(truncateLength / 80, MAX_COLLAPSED_LINES) * LINE_HEIGHT_PX,
    [truncateLength],
  );

  // info 展开/收起切换
  const handleToggle = useCallback(() => {
    setExpanded((prev) => {
      const next = !prev;
      onExpandChange?.(next);
      return next;
    });
  }, [onExpandChange]);

  // info 短文本直接渲染
  if (!needsTruncation) {
    return <>{children}</>;
  }

  return (
    <S.CompactContainer>
      {expanded ? (
        <S.ExpandedContent>{children}</S.ExpandedContent>
      ) : (
        <S.CollapsedContent $truncateHeight={truncateHeight}>
          {children}
        </S.CollapsedContent>
      )}
      <S.ToggleButton onClick={handleToggle}>
        {expanded ? (
          <>
            <UpOutlined />
            收起
            <S.StatsInfo>（共 {text.length} 字）</S.StatsInfo>
          </>
        ) : (
          <>
            <DownOutlined />
            展开查看全部
            <S.StatsInfo>（共 {text.length} 字）</S.StatsInfo>
          </>
        )}
      </S.ToggleButton>
    </S.CompactContainer>
  );
};