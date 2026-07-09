import React, { memo } from 'react';
import styled from 'styled-components';
import { CloseOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

/**
 * 头部属性
 */
interface BookmarkDrawerHeaderProps {
  /** 关闭抽屉 */
  onClose: () => void;
}

/**
 * 头部容器
 */
const Header = styled.header`
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px 0 14px;
  background: ${Color.BookmarkDrawerHeaderBackground};
  color: ${Color.White};
  flex-shrink: 0;
`;

/**
 * 标题文本
 */
const Title = styled.div`
  font-size: 13px;
  font-weight: 500;
`;

/**
 * 右侧操作区
 */
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

/**
 * 图标按钮
 */
const IconButton = styled.button`
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: ${Color.EdgeWhiteAlpha55};
  cursor: pointer;
  font-size: ${FontSize.Small};

  &:hover {
    background: ${Color.EdgeWhiteAlpha12};
    color: ${Color.White};
  }
`;

/**
 * 书签抽屉头部
 */
export const BookmarkDrawerHeader = memo<BookmarkDrawerHeaderProps>(({ onClose }) => {
  return (
    <Header>
      <Title>书签</Title>
      <Actions>
        <IconButton aria-label="关闭书签侧栏" onClick={onClose} type="button">
          <CloseOutlined />
        </IconButton>
      </Actions>
    </Header>
  );
});

BookmarkDrawerHeader.displayName = 'BookmarkDrawerHeader';
