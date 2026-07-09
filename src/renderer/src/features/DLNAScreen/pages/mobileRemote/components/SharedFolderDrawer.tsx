import {
  DownloadOutlined,
  DesktopOutlined,
  CustomerServiceOutlined,
  FileOutlined,
  FolderOutlined,
  PlayCircleOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { Button, Drawer, Empty, Spin } from 'antd';
import { useCallback, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { formatFileSize } from '../utils/format';
import type { SharedFileItem, SharedFolderInfo } from '../types';
import {
  BreadcrumbBar,
  BreadcrumbSegment,
  BreadcrumbSeparator,
  FileActions,
  FileIconWrap,
  FileInfoWrap,
  FileItemRow,
  FileListContent,
  FileListPanel,
  FileMeta,
  FileName,
  FolderTabButton,
  FolderTabList,
  SharedDrawerBody,
  SharedSearchBar,
  SharedSearchInput,
} from './SharedFolderDrawer.styled';

/** 共享文件夹抽屉属性 */
type SharedFolderDrawerProps = {
  open: boolean;
  sharedFolders: SharedFolderInfo[];
  sharedFiles: SharedFileItem[];
  sharedCurrentPath: string;
  activeSharedFolderId?: number;
  sharedFolderLoading: boolean;
  onClose: () => void;
  onSwitchFolder: (folderId: number) => void;
  onEnterSubPath: (subPath: string) => void;
  onBreadcrumbClick: (index: number) => void;
  allowSystemOpen?: boolean;
  supportPlaylistCast?: boolean;
  onCastFile: (file: SharedFileItem) => void;
  onCastFolderPlaylist: (folder: SharedFileItem) => void;
  onOpenPreview: (file: SharedFileItem) => void;
  onOpenFile: (file: SharedFileItem) => void;
  onDownload: (file: SharedFileItem) => void;
  onSearch: (keyword: string) => void;
};

/** 获取文件媒体图标 */
const getMediaIcon = (file: SharedFileItem) => {
  if (file.isDirectory) {
    return <FolderOutlined style={{ color: '#f5c53f' }} />;
  }

  switch (file.mediaKind) {
    case 'video':
      return <VideoCameraOutlined style={{ color: '#2c68ff' }} />;
    case 'audio':
      return <CustomerServiceOutlined style={{ color: '#21c990' }} />;
    default:
      return <FileOutlined style={{ color: '#747C92' }} />;
  }
};

/** 共享文件夹抽屉 */
export const SharedFolderDrawer = ({
  open,
  sharedFolders,
  sharedFiles,
  sharedCurrentPath,
  activeSharedFolderId,
  sharedFolderLoading,
  allowSystemOpen,
  supportPlaylistCast,
  onClose,
  onSwitchFolder,
  onEnterSubPath,
  onCastFolderPlaylist,
  onBreadcrumbClick,
  onCastFile,
  onOpenPreview,
  onOpenFile,
  onDownload,
  onSearch,
}: SharedFolderDrawerProps) => {
  /** 搜索关键词 */
  const [searchKeyword, setSearchKeyword] = useState('');
  /** 面包屑路径段 */
  const breadcrumbSegments = useMemo(() => {
    if (!sharedCurrentPath) {
      return [];
    }

    return sharedCurrentPath.split('/').filter(Boolean);
  }, [sharedCurrentPath]);

  /** 执行搜索 */
  const handleSearch = useCallback((value?: string) => {
    const nextKeyword = typeof value === 'string' ? value.trim() : '';
    setSearchKeyword(nextKeyword);
    onSearch(nextKeyword);
  }, [onSearch]);

  /** 更新搜索关键词 */
  const handleSearchChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const nextKeyword = event.target.value;
    setSearchKeyword(nextKeyword);

    if (!nextKeyword.trim()) {
      onSearch('');
    }
  }, [onSearch]);

  /** 进入子目录并清空搜索 */
  const handleEnterFolder = useCallback((subPath: string) => {
    setSearchKeyword('');
    onEnterSubPath(subPath);
  }, [onEnterSubPath]);

  /** 点击面包屑并清空搜索 */
  const handleBreadcrumbClick = useCallback((index: number) => {
    setSearchKeyword('');
    onBreadcrumbClick(index);
  }, [onBreadcrumbClick]);

  /** 切换共享文件夹并清空搜索 */
  const handleSwitchFolder = useCallback((folderId: number) => {
    setSearchKeyword('');
    onSwitchFolder(folderId);
  }, [onSwitchFolder]);

  return (
    <Drawer title="共享文件" open={open} onClose={onClose} placement="bottom" height="82%">
      <SharedDrawerBody>
        <FolderTabList>
          {sharedFolders.map((folder) => (
            <FolderTabButton
              key={folder.id}
              $active={folder.id === activeSharedFolderId}
              onClick={() => handleSwitchFolder(folder.id)}
            >
              {folder.name}
            </FolderTabButton>
          ))}
          {sharedFolders.length === 0 ? (
            <Empty description="暂无共享文件夹" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : null}
        </FolderTabList>
        <FileListPanel>
          <SharedSearchBar>
            <SharedSearchInput
              allowClear
              enterButton="搜索"
              value={searchKeyword}
              placeholder="搜索当前目录及子文件"
              onChange={handleSearchChange}
              onSearch={handleSearch}
            />
          </SharedSearchBar>
          <FileListContent>
            {sharedFolderLoading ? (
              <Spin />
            ) : (
              <>
                {breadcrumbSegments.length > 0 ? (
                <BreadcrumbBar>
                  <BreadcrumbSegment onClick={() => handleBreadcrumbClick(-1)}>根目录</BreadcrumbSegment>
                  {breadcrumbSegments.map((segment, index) => (
                    <span key={`${segment}-${index}`}>
                      <BreadcrumbSeparator>/</BreadcrumbSeparator>
                      <BreadcrumbSegment onClick={() => handleBreadcrumbClick(index)}>
                        {segment}
                      </BreadcrumbSegment>
                    </span>
                  ))}
                </BreadcrumbBar>
              ) : null}
              {sharedFiles.length === 0 ? (
                <Empty description="当前文件夹为空" />
              ) : (
                sharedFiles.map((file) => (
                  <FileItemRow key={file.path}>
                    <FileIconWrap>{getMediaIcon(file)}</FileIconWrap>
                    <FileInfoWrap>
                      <FileName>{file.name}</FileName>
                      {!file.isDirectory ? (
                        <FileMeta>{formatFileSize(file.size)}</FileMeta>
                      ) : null}
                    </FileInfoWrap>
                    <FileActions>
                      {file.isDirectory ? (
                        <>
                          {supportPlaylistCast ? (
                            <Button size="small" type="primary" icon={<PlayCircleOutlined />} onClick={() => onCastFolderPlaylist(file)}>
                              快速投屏
                            </Button>
                          ) : null}
                          <Button size="small" icon={<FolderOutlined />} onClick={() => handleEnterFolder(file.path)}>
                            进入
                          </Button>
                        </>
                      ) : (
                        <>
                          {(file.mediaKind === 'video' || file.mediaKind === 'audio') && (
                            <Button size="small" type="primary" icon={<PlayCircleOutlined />} onClick={() => onCastFile(file)}>
                              投屏
                            </Button>
                          )}
                          {(file.mediaKind === 'video' || file.mediaKind === 'audio') && (
                            <Button size="small" icon={<VideoCameraOutlined />} onClick={() => onOpenPreview(file)}>
                              预览
                            </Button>
                          )}
                          {allowSystemOpen ? (
                            <Button size="small" icon={<DesktopOutlined />} onClick={() => onOpenFile(file)}>
                              系统打开
                            </Button>
                          ) : null}
                          <Button size="small" icon={<DownloadOutlined />} onClick={() => onDownload(file)}>
                            下载
                          </Button>
                        </>
                      )}
                    </FileActions>
                  </FileItemRow>
                ))
                )}
              </>
            )}
          </FileListContent>
        </FileListPanel>
      </SharedDrawerBody>
    </Drawer>
  );
};
