/**
 * 文件共享浏览器 — 页面入口组件
 * 使用 antd Layout (Layout.Sider + Layout.Content) 替代原有 styled-components 布局
 * 支持深色/浅色主题切换，集成 useThemeMode hook
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Layout } from 'antd';
import styled from 'styled-components';
import { FileBrowserSidebar } from './components/FileBrowserSidebar';
import { FileBrowserToolbar } from './components/FileBrowserToolbar';
import { BreadcrumbNav } from './components/BreadcrumbNav';
import { FileListTable } from './components/FileListTable';
import { UploadModal } from './components/UploadModal';
import { NewFolderModal } from './components/NewFolderModal';
import { MediaPreviewModal } from './components/MediaPreviewModal';
import { WriteClipboardModal } from './components/WriteClipboardModal';
import { useFileList } from './hooks/useFileList';
import { useThemeMode } from './hooks/useThemeMode';
import { useReadClipboard, useShareFolderRunningList } from './apis/fileShare';
import { CategoryKey, FileItem, SharedFolderItem } from './types';
import { isValidRoutePrefix } from './utils/validateRoutePrefix';

const { Sider, Content } = Layout;

export const FileBrowserPage = (): React.ReactElement<any> => {
  /** 从 URL 参数中提取 baseUrl */
  const baseUrl = useMemo(() => {
    const params = new URLSearchParams(window.location.search);

    return params.get('baseUrl') || '';
  }, []);

  /** 主题模式管理 */
  const { isDark, toggleTheme } = useThemeMode();

  /** 分类筛选状态 */
  const [activeCategory, setActiveCategory] = useState<CategoryKey>('all');
  /** 搜索关键词 */
  const [searchValue, setSearchValue] = useState('');
  /** 模态框显示状态 */
  const [uploadVisible, setUploadVisible] = useState(false);
  const [newFolderVisible, setNewFolderVisible] = useState(false);
  const [writeClipboardVisible, setWriteClipboardVisible] = useState(false);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);

  /** 文件列表数据 */
  const { loading, error, response, filteredFiles, categoryCounts, fetch } =
    useFileList(baseUrl, activeCategory);

  /** 剪贴板读取 API */
  const [, readClipboard] = useReadClipboard();

  /**
   * 共享文件夹列表 API（非 manual 模式，挂载时自动获取）
   * 使用 useRequest 原生 loading / error / data 状态，消除手动状态管理
   */
  const [
    {
      data: folderData,
      loading: sharedFoldersLoading,
      error: sharedFoldersError,
    },
    fetchRunningFolders,
  ] = useShareFolderRunningList();

  /** 经过运行时校验的共享文件夹列表 */
  const sharedFolders = useMemo<SharedFolderItem[]>(() => {
    console.log('[fileBrowser] API 响应 folderData:', folderData);

    // 兼容两种响应格式：数组 或 { list: [] }
    const rawList: unknown[] = Array.isArray(folderData)
      ? folderData
      : (folderData as Record<string, unknown>)?.list as unknown[];

    if (!Array.isArray(rawList)) {
      console.warn(
        '[fileBrowser] 无法解析 folderData:',
        folderData,
      );
      return [];
    }

    console.log(
      '[fileBrowser] 原始列表数量:',
      rawList.length,
    );

    return rawList.filter(
      (item): item is SharedFolderItem => {
        const isValid =
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).id === 'number' &&
          typeof (item as Record<string, unknown>).name === 'string' &&
          typeof (item as Record<string, unknown>).routePrefix === 'string' &&
          isValidRoutePrefix(
            (item as Record<string, unknown>).routePrefix,
          );

        if (!isValid) {
          console.warn('[fileBrowser] 过滤掉无效项:', item);
        }

        return isValid;
      },
    );
  }, [folderData]);

  /** 文件夹导航（SPA 无刷新） */
  const handleFolderNavigate = useCallback(
    (href: string) => {
      // 更新浏览器地址栏（不刷新页面）
      const url = new URL(window.location.href);
      url.searchParams.set('baseUrl', href);
      window.history.pushState(null, '', url.toString());

      // 重新获取新目录数据
      fetch(href);
      setSearchValue('');
    },
    [fetch],
  );

  /** 媒体预览 */
  const handleMediaPreview = useCallback((file: FileItem) => {
    setPreviewFile(file);
  }, []);

  /** 上传成功后刷新列表 */
  const handleUploadSuccess = useCallback(() => {
    setUploadVisible(false);
    fetch(baseUrl);
  }, [baseUrl, fetch]);

  /** 新建文件夹成功后刷新列表 */
  const handleNewFolderSuccess = useCallback(() => {
    setNewFolderVisible(false);
    fetch(baseUrl);
  }, [baseUrl, fetch]);

  /** 读取远端剪贴板 */
  const handleReadClipboard = useCallback(async () => {
    try {
      const result = await readClipboard();
      const response = result.data;

      if (response?.type === 'text' && response.data) {
        await navigator.clipboard.writeText(response.data);
      }
    } catch {
      // 静默处理
    }
  }, [readClipboard]);

  /** 手动触发刷新共享文件夹列表 */
  const refreshSharedFolders = useCallback(() => {
    fetchRunningFolders();
  }, [fetchRunningFolders]);

  /** 切换共享文件夹（全页跳转，走 Express 目录重定向标准流程） */
  const handleSwitchFolder = useCallback(
    (folder: SharedFolderItem) => {
      if (!isValidRoutePrefix(folder.routePrefix)) {
        console.error('[fileBrowser] 非法的 routePrefix:', folder.routePrefix);
        return;
      }
      // routePrefix 可能不带前导 /，需要补全
      const basePath = folder.routePrefix.startsWith('/')
        ? folder.routePrefix
        : `/${folder.routePrefix}`;
      // 跨共享文件夹切换需要全页跳转，使用 file-browser.html + baseUrl 标准格式
      // 不能使用 SPA 导航（pushState + fetch），因为不同文件夹对应不同的 Express router
      window.location.href = `/file-browser.html?baseUrl=${encodeURIComponent(basePath)}`;
    },
    [],
  );

  /** 调试日志：API 错误状态 */
  React.useEffect(() => {
    if (sharedFoldersError) {
      console.error(
        '[fileBrowser] 共享文件夹列表 API 出错:',
        sharedFoldersError,
      );
    }
  }, [sharedFoldersError]);

  /** 调试日志：最终渲染的 sharedFolders */
  React.useEffect(() => {
    console.log(
      '[fileBrowser] 最终 sharedFolders:',
      sharedFolders.length,
      sharedFolders,
    );
  }, [sharedFolders]);

  /** 浏览器前进/后退支持 */
  React.useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const newBaseUrl = params.get('baseUrl') || '';

      if (newBaseUrl) {
        fetch(newBaseUrl);
      }
    };

    window.addEventListener('popstate', handlePopState);

    return () => window.removeEventListener('popstate', handlePopState);
  }, [fetch]);

  return (
    <PageLayout isDark={isDark}>
      <Layout hasSider style={{ height: '100%' }}>
        <StyledSider width={220} isDark={isDark}>
          <FileBrowserSidebar
            activeCategory={activeCategory}
            onCategoryChange={setActiveCategory}
            categoryCounts={categoryCounts}
            isDark={isDark}
          />
        </StyledSider>
        <StyledContent isDark={isDark}>
          <FileBrowserToolbar
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            showUpload={response?.uploadEnabled ?? false}
            onUpload={() => setUploadVisible(true)}
            showNewFolder={response?.uploadEnabled ?? false}
            onNewFolder={() => setNewFolderVisible(true)}
            showClipboard={response?.clipboardEnabled ?? false}
            onReadClipboard={handleReadClipboard}
            onWriteClipboard={() => setWriteClipboardVisible(true)}
            isDark={isDark}
            onToggleTheme={toggleTheme}
            sharedFolders={sharedFolders}
            activeRoutePrefix={baseUrl}
            sharedFoldersLoading={sharedFoldersLoading}
            sharedFoldersError={sharedFoldersError}
            onSwitchFolder={handleSwitchFolder}
            onRefreshFolders={refreshSharedFolders}
          />
          <BreadcrumbNav
            items={response?.breadcrumbs ?? []}
            onNavigate={handleFolderNavigate}
            isDark={isDark}
          />
          {loading && <StatusText isDark={isDark}>加载中...</StatusText>}
          {error ? <ErrorText>加载失败，请刷新重试</ErrorText> : null}
          {!loading && !error && (
            <FileListTable
              files={filteredFiles}
              response={response}
              searchValue={searchValue}
              onFolderNavigate={handleFolderNavigate}
              onMediaPreview={handleMediaPreview}
              isDark={isDark}
            />
          )}
        </StyledContent>
      </Layout>

      <UploadModal
        uploadRoutePath={response?.uploadRoutePath || ''}
        visible={uploadVisible}
        onClose={() => setUploadVisible(false)}
        onSuccess={handleUploadSuccess}
      />
      <NewFolderModal
        baseUrl={baseUrl}
        visible={newFolderVisible}
        onClose={() => setNewFolderVisible(false)}
        onSuccess={handleNewFolderSuccess}
      />
      <WriteClipboardModal
        visible={writeClipboardVisible}
        onClose={() => setWriteClipboardVisible(false)}
      />
      <MediaPreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
      />
    </PageLayout>
  );
};

/** 页面根容器，全屏背景 */
const PageLayout = styled.div<{ isDark: boolean }>`
  height: 100vh;
  background: ${({ isDark }) => (isDark ? '#13132b' : '#ffffff')};
  font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif;
  transition: background 0.3s ease;
`;

/** 左侧侧边栏，带右边框 */
const StyledSider = styled(Sider)<{ isDark: boolean }>`
  background: ${({ isDark }) => (isDark ? '#1a1a2e' : '#f5f5f5')} !important;

  .ant-layout-sider-children {
    height: 100%;
  }
`;

/** 右侧主内容区域，可滚动 */
const StyledContent = styled(Content)<{ isDark: boolean }>`
  padding: 0 24px 24px;
  overflow-y: auto;
  background: ${({ isDark }) => (isDark ? '#13132b' : '#ffffff')};
  transition: background 0.3s ease;
`;

/** 加载中/空状态通用文本 */
const StatusText = styled.div<{ isDark: boolean }>`
  padding: 40px 0;
  text-align: center;
  color: ${({ isDark }) => (isDark ? '#888' : '#999999')};
  font-size: 14px;
`;

/** 错误状态文本 */
const ErrorText = styled.div`
  padding: 40px 0;
  text-align: center;
  color: #ff4d4f;
  font-size: 14px;
`;
