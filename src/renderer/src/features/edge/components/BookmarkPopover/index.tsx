import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Button, Input, Select } from 'antd';
import { CheckOutlined, FolderAddOutlined } from '@ant-design/icons';
import {
  BookmarkFolderNode,
  BookmarkFolderOption,
  BookmarkLinkNode,
  BookmarkNode,
} from '../../types';
import { processUrl } from '../../utils/urlUtils';
import { BookmarkFavicon } from '../BookmarkFavicon';
import {
  Popover,
  PopoverHeader,
  PopoverTitle,
  PopoverBody,
  FieldGroup,
  FieldLabel,
  ActionRow,
  PageInfo,
  PageTitle,
  PageUrl,
} from './styled';

// 书签浮框属性
interface BookmarkPopoverProps {
  /** 是否显示 */
  open: boolean;

  /** 当前页面 URL */
  url: string;

  /** 当前页面标题 */
  title: string;

  /** 当前页面图标 */
  icon?: string;

  /** 已有书签 */
  bookmarkedNode: BookmarkLinkNode | null;

  /** 书签栏根目录 ID */
  bookmarkBarId: string;

  /** 文件夹列表 */
  folderOptions: BookmarkFolderOption[];

  /** 获取子节点 */
  getChildren: (parentId: string) => BookmarkNode[];

  /** 保存书签 */
  onSaveBookmark: (params: {
    id?: string;
    title: string;
    url: string;
    parentId: string;
    icon?: string;
  }) => void;

  /** 创建文件夹 */
  onCreateFolder: (params: { title: string; parentId: string }) => Promise<BookmarkFolderNode>;

  /** 关闭浮框 */
  onClose: () => void;
}

// 书签浮框
export const BookmarkPopover = memo<BookmarkPopoverProps>(
  ({
    open,
    url,
    title,
    icon,
    bookmarkedNode,
    bookmarkBarId,
    folderOptions,
    getChildren,
    onSaveBookmark,
    onCreateFolder,
    onClose,
  }) => {
    /** 书签名称 */
    const [bookmarkTitle, setBookmarkTitle] = useState(title);

    /** 书签路径 */
    const [parentId, setParentId] = useState(bookmarkedNode?.parentId || bookmarkBarId);

    /** 新文件夹名称 */
    const [folderTitle, setFolderTitle] = useState('');

    /** 是否显示新文件夹输入 */
    const [showFolderInput, setShowFolderInput] = useState(false);

    /** 当前路径节点 */
    const selectedFolder = useMemo(
      () => folderOptions.find((item) => item.value === parentId),
      [folderOptions, parentId],
    );

    /** 当前文件夹子节点 */
    const currentChildren = useMemo(() => getChildren(parentId), [getChildren, parentId]);

    /** 同步浮框表单 */
    useEffect(() => {
      setBookmarkTitle(title);
      setParentId(bookmarkedNode?.parentId || bookmarkBarId);
      setFolderTitle('');
      setShowFolderInput(false);
    }, [bookmarkBarId, bookmarkedNode, title, url]);

    /** 保存书签 */
    const handleSave = useCallback(() => {
      onSaveBookmark({
        id: bookmarkedNode?.id,
        title: bookmarkTitle.trim() || title,
        url: processUrl(url),
        parentId,
        icon,
      });
      onClose();
    }, [bookmarkTitle, bookmarkedNode?.id, icon, onClose, onSaveBookmark, parentId, title, url]);

    /** 创建子文件夹 */
    const handleCreateFolder = useCallback(async () => {
      const createdFolder = await onCreateFolder({
        title: folderTitle.trim() || '新建文件夹',
        parentId,
      });

      setParentId(createdFolder.id);
      setFolderTitle('');
      setShowFolderInput(false);
    }, [folderTitle, onCreateFolder, parentId]);

    if (!open) {
      return null;
    }

    return (
      // info data-edge-overlay：浮层遮挡检测标记（原生视图隐藏让位，见 utils/overlayDetector.ts）
      <Popover
        data-edge-overlay="bookmark-popover"
        onClick={(event) => event.stopPropagation()}
      >
        <PopoverHeader>
          <PopoverTitle>{bookmarkedNode ? '编辑书签' : '添加书签'}</PopoverTitle>
          <Button onClick={onClose} size="small" type="text">
            关闭
          </Button>
        </PopoverHeader>
        <PopoverBody>
          <PageInfo>
            <PageTitle>
              <BookmarkFavicon pageUrl={url} hintFaviconUrl={icon} size={16} />
              {title || '新标签页'}
            </PageTitle>
            <PageUrl>{url}</PageUrl>
          </PageInfo>

          <FieldGroup>
            <FieldLabel>名称</FieldLabel>
            <Input
              value={bookmarkTitle}
              onChange={(event) => setBookmarkTitle(event.target.value)}
              placeholder="输入书签名称"
            />
          </FieldGroup>

          <FieldGroup>
            <FieldLabel>存放位置</FieldLabel>
            <Select
              value={parentId}
              options={folderOptions}
              onChange={setParentId}
              placeholder="选择书签文件夹"
            />
            {selectedFolder ? (
              <PageUrl>当前目录：{selectedFolder.label}</PageUrl>
            ) : null}
          </FieldGroup>

          {showFolderInput ? (
            <FieldGroup>
              <FieldLabel>新建子文件夹</FieldLabel>
              <Input
                value={folderTitle}
                onChange={(event) => setFolderTitle(event.target.value)}
                placeholder="输入文件夹名称"
              />
              <ActionRow>
                <Button onClick={() => setShowFolderInput(false)}>取消</Button>
                <Button onClick={() => void handleCreateFolder()} icon={<FolderAddOutlined />} type="primary">
                  创建并进入
                </Button>
              </ActionRow>
            </FieldGroup>
          ) : (
            <Button onClick={() => setShowFolderInput(true)} icon={<FolderAddOutlined />} block>
              新建子文件夹
            </Button>
          )}

          {currentChildren.some((node) => node.type === 'folder') ? (
            <PageUrl>
              当前目录已有子文件夹，保存后可继续在书签管理中整理层级。
            </PageUrl>
          ) : null}

          <ActionRow>
            <Button onClick={onClose}>取消</Button>
            <Button onClick={handleSave} icon={<CheckOutlined />} type="primary">
              保存书签
            </Button>
          </ActionRow>
        </PopoverBody>
      </Popover>
    );
  },
);

BookmarkPopover.displayName = 'BookmarkPopover';
