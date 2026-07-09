import React, { memo } from 'react';
import styled from 'styled-components';
import { PlusOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

/**
 * 底部属性
 */
interface BookmarkDrawerFooterProps {
  /** 添加当前标签页 */
  onAddCurrentTab: () => void;
}

/**
 * 底部容器
 */
const Footer = styled.footer`
  padding: 10px;
  background: ${Color.BookmarkDrawerBackground};
  flex-shrink: 0;
`;

/**
 * 添加按钮
 */
const AddButton = styled.button`
  width: 100%;
  height: 40px;
  border: none;
  border-radius: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: ${Color.BookmarkDrawerFooterButtonBackground};
  color: ${Color.BookmarkDrawerTextPrimary};
  cursor: pointer;
  font-size: ${FontSize.Small};
  font-weight: 500;

  &:hover {
    background: ${Color.BookmarkDrawerIconSelectedBackground};
  }
`;

/**
 * 加号图标
 */
const PlusIcon = styled.span`
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: ${Color.BookmarkDrawerListBackground};
  color: ${Color.BookmarkDrawerFocus};
  font-size: ${FontSize.XSmall};
`;

/**
 * 书签抽屉底部
 */
export const BookmarkDrawerFooter = memo<BookmarkDrawerFooterProps>(({ onAddCurrentTab }) => {
  return (
    <Footer>
      <AddButton onClick={onAddCurrentTab} type="button">
        <PlusIcon>
          <PlusOutlined />
        </PlusIcon>
        添加当前标签页
      </AddButton>
    </Footer>
  );
});

BookmarkDrawerFooter.displayName = 'BookmarkDrawerFooter';
