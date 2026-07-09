import React, { memo } from 'react';
import styled from 'styled-components';
import { EditOutlined, FilterOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

/**
 * 工具栏属性
 */
interface BookmarkDrawerToolbarProps {
  /** 是否打开菜单 */
  menuOpen: boolean;

  /** 是否导入中 */
  importing: boolean;

  /** 是否导出中 */
  exporting: boolean;

  /** 切换菜单 */
  onToggleMenu: () => void;

  /** 导入书签 */
  onImportFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;

  /** 导出书签 */
  onExportBookmarks: () => void;
}

/**
 * 工具栏容器
 */
const Toolbar = styled.div`
  height: 42px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  border-bottom: 1px solid ${Color.BookmarkDrawerDivider};
  flex-shrink: 0;
`;

/**
 * 左侧信息区
 */
const Left = styled.div`
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
`;

/**
 * 标题文本
 */
const Title = styled.div`
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
`;

/**
 * 排序文本
 */
const SortText = styled.div`
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.XSmall};
  white-space: nowrap;
`;

/**
 * 右侧操作区
 */
const Actions = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
`;

/**
 * 图标按钮
 */
const IconButton = styled.button`
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: ${Color.BookmarkDrawerTextSecondary};
  cursor: pointer;

  &:hover {
    background: ${Color.BookmarkDrawerHoverBackground};
    color: ${Color.BookmarkDrawerTextPrimary};
  }
`;

/**
 * 静态图标
 */
const StaticIcon = styled.span`
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: ${Color.BookmarkDrawerTextSecondary};
`;

/**
 * 菜单面板
 */
const Menu = styled.div`
  position: absolute;
  right: 0;
  top: 34px;
  z-index: 3;
  width: 180px;
  padding: 6px;
  border-radius: 8px;
  background: ${Color.BookmarkDrawerListBackground};
  box-shadow: 0 8px 24px ${Color.BookmarkDrawerMenuShadow};
  border: 1px solid ${Color.BookmarkDrawerDivider};
`;

/**
 * 菜单项
 */
const MenuItem = styled.button`
  width: 100%;
  height: 36px;
  border: none;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  background: transparent;
  color: ${Color.BookmarkDrawerTextPrimary};
  cursor: pointer;
  font-size: 13px;
  text-align: left;

  &:disabled {
    cursor: not-allowed;
    color: ${Color.BookmarkDrawerTextSecondary};
    opacity: 0.6;
  }

  &:hover:not(:disabled) {
    background: ${Color.BookmarkDrawerHoverBackground};
  }
`;

/**
 * 隐藏文件输入框
 */
const HiddenFileInput = styled.input`
  display: none;
`;

/**
 * 书签抽屉工具栏
 */
export const BookmarkDrawerToolbar = memo<BookmarkDrawerToolbarProps>(
  ({
    menuOpen,
    importing,
    exporting,
    onToggleMenu,
    onImportFileChange,
    onExportBookmarks,
  }) => {
    return (
      <Toolbar>
        <Left>
          <Title>所有书签</Title>
          <SortText>创建时间</SortText>
        </Left>
        <Actions>
          <StaticIcon aria-hidden>
            <FilterOutlined />
          </StaticIcon>
          <StaticIcon aria-hidden>
            <UnorderedListOutlined />
          </StaticIcon>
          <IconButton aria-label="书签操作" aria-expanded={menuOpen} onClick={onToggleMenu} type="button">
            <EditOutlined />
          </IconButton>
          {menuOpen ? (
            <Menu role="menu">
              <MenuItem as="label">
                {importing ? '导入中' : '导入书签'}
                <HiddenFileInput accept=".html,.htm,text/html" onChange={onImportFileChange} type="file" />
              </MenuItem>
              <MenuItem disabled={exporting} onClick={onExportBookmarks} type="button">
                {exporting ? '导出中' : '导出书签'}
              </MenuItem>
            </Menu>
          ) : null}
        </Actions>
      </Toolbar>
    );
  },
);

BookmarkDrawerToolbar.displayName = 'BookmarkDrawerToolbar';
