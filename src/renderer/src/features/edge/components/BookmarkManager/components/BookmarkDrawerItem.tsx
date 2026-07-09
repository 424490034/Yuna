import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { DeleteOutlined, FolderFilled } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { BookmarkNode } from '../../../types';
import { BookmarkFavicon } from '../../BookmarkFavicon';

/**
 * 列表项属性
 */
interface BookmarkDrawerItemProps {
  /** 书签节点 */
  node: BookmarkNode;

  /** 子节点数量 */
  childCount: number;

  /** 打开节点 */
  onOpenNode: (node: BookmarkNode) => void;

  /** 删除节点 */
  onDeleteNode: (nodeId: string) => void;
}

/**
 * 列表行
 */
const Row = styled.div`
  min-height: 70px;
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px;
  align-items: center;
  padding: 6px 8px;
  border-radius: 8px;

  &:hover {
    background: ${Color.BookmarkDrawerHoverBackground};
  }
`;

/**
 * 主按钮
 */
const MainButton = styled.button`
  min-width: 0;
  border: none;
  background: transparent;
  display: grid;
  grid-template-columns: 56px 1fr;
  gap: 10px;
  align-items: center;
  color: ${Color.BookmarkDrawerTextPrimary};
  text-align: left;
  cursor: pointer;
`;

/**
 * 图标块
 */
const IconBlock = styled.div<{ $selected: boolean }>`
  width: 56px;
  height: 56px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: ${({ $selected }) =>
    $selected ? Color.BookmarkDrawerIconSelectedBackground : Color.BookmarkDrawerIconBackground};
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Large};
  overflow: hidden;
`;

/**
 * 文本区域
 */
const Text = styled.div`
  min-width: 0;
`;

/**
 * 标题文本
 */
const Title = styled.div`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: 13px;
  line-height: 20px;
`;

/**
 * 描述文本
 */
const Desc = styled.div`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Small};
  line-height: 18px;
`;

/**
 * 文件夹数量
 */
const Count = styled.div`
  margin-top: 2px;
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.XSmall};
`;

/**
 * 行操作区
 */
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

/**
 * 行操作按钮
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
    background: ${Color.BookmarkDrawerActiveBackground};
    color: ${Color.BookmarkDrawerTextPrimary};
  }
`;

/**
 * 书签抽屉列表项
 */
export const BookmarkDrawerItem = memo<BookmarkDrawerItemProps>(
  ({ node, childCount, onOpenNode, onDeleteNode }) => {
    /**
     * 打开当前节点
     */
    const handleOpenNode = useCallback(() => {
      onOpenNode(node);
    }, [node, onOpenNode]);

    /**
     * 删除当前节点
     */
    const handleDeleteNode = useCallback(() => {
      onDeleteNode(node.id);
    }, [node.id, onDeleteNode]);

    return (
      <Row>
        <MainButton onClick={handleOpenNode} type="button">
          <IconBlock $selected={node.type === 'folder'}>
            {node.type === 'bookmark' ? (
              <BookmarkFavicon
                pageUrl={node.url}
                fallbackIcon={node.icon}
                size={20}
              />
            ) : (
              <FolderFilled style={{ color: Color.Folder }} />
            )}
          </IconBlock>
          <Text>
            <Title>{node.title}</Title>
            <Desc>{node.type === 'bookmark' ? node.url : '文件夹'}</Desc>
            {node.type === 'folder' ? <Count>{childCount}</Count> : null}
          </Text>
        </MainButton>
        <Actions>
          <IconButton aria-label="删除书签项" onClick={handleDeleteNode} type="button">
            <DeleteOutlined />
          </IconButton>
        </Actions>
      </Row>
    );
  },
);

BookmarkDrawerItem.displayName = 'BookmarkDrawerItem';
