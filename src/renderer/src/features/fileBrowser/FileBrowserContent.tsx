/**
 * 文件共享浏览器 — 页面内容组件
 * 组装页面状态与各子组件，承载布局骨架与弹窗挂载
 */
import React from 'react';
import { Drawer } from 'antd';
import { FileBrowserSidebar } from './components/FileBrowserSidebar';
import { FileBrowserToolbar } from './components/FileBrowserToolbar';
import { BreadcrumbNav } from './components/BreadcrumbNav';
import { FileListTable } from './components/FileListTable';
import { FileCardList } from './components/FileCardList';
import { UploadModal } from './components/UploadModal';
import { NewFolderModal } from './components/NewFolderModal';
import { MediaPreviewModal } from './components/MediaPreviewModal';
import { WriteClipboardModal } from './components/WriteClipboardModal';
import { ClipboardReadModal } from './components/ClipboardReadModal';
import {
  ErrorText,
  PageInnerLayout,
  PageLayout,
  StatusText,
  StyledContent,
  StyledSider,
} from './components/fileBrowserLayout.styles';
import { useFileBrowserState } from './hooks/useFileBrowserState';
import { useSharedFolders } from './hooks/useSharedFolders';
import { useClipboardRead } from './hooks/useClipboardRead';

export const FileBrowserContent: React.FC = () => {
  /** 页面状态与交互 */
  const {
    baseUrl,
    isDark,
    toggleTheme,
    isMobile,
    drawerOpen,
    activeCategory,
    searchValue,
    uploadVisible,
    newFolderVisible,
    writeClipboardVisible,
    previewFile,
    loading,
    error,
    response,
    filteredFiles,
    categoryCounts,
    setSearchValue,
    setUploadVisible,
    setNewFolderVisible,
    setWriteClipboardVisible,
    setPreviewFile,
    handleFolderNavigate,
    handleCategoryChange,
    handleOpenSidebar,
    handleCloseSidebar,
    handleMediaPreview,
    handleUploadSuccess,
    handleNewFolderSuccess,
  } = useFileBrowserState();

  /** 运行中的共享文件夹列表 */
  const {
    sharedFolders,
    sharedFoldersLoading,
    sharedFoldersError,
    refreshSharedFolders,
    handleSwitchFolder,
  } = useSharedFolders();

  /** 远端剪贴板读取与降级 */
  const {
    clipboardReadContent,
    clipboardReadModalVisible,
    clipboardTextRef,
    handleReadClipboard,
    handleCopyFromModal,
    handleCloseClipboardReadModal,
  } = useClipboardRead();

  return (
    <PageLayout isDark={isDark}>
      <PageInnerLayout hasSider={!isMobile}>
        {isMobile ? (
          <Drawer
            placement="left"
            open={drawerOpen}
            onClose={handleCloseSidebar}
            width={260}
            title="文件管理器"
            styles={{ body: { padding: 0 } }}
          >
            <FileBrowserSidebar
              activeCategory={activeCategory}
              onCategoryChange={handleCategoryChange}
              categoryCounts={categoryCounts}
              isDark={isDark}
              hideTitle
            />
          </Drawer>
        ) : (
          <StyledSider width={220} isDark={isDark}>
            <FileBrowserSidebar
              activeCategory={activeCategory}
              onCategoryChange={handleCategoryChange}
              categoryCounts={categoryCounts}
              isDark={isDark}
            />
          </StyledSider>
        )}
        <StyledContent isDark={isDark} $isMobile={isMobile}>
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
            isMobile={isMobile}
            onOpenSidebar={handleOpenSidebar}
            sidebarOpen={drawerOpen}
          />
          <BreadcrumbNav
            items={response?.breadcrumbs ?? []}
            onNavigate={handleFolderNavigate}
            isDark={isDark}
            isMobile={isMobile}
          />
          {loading && <StatusText isDark={isDark}>加载中...</StatusText>}
          {error ? <ErrorText>加载失败，请刷新重试</ErrorText> : null}
          {!loading && !error && isMobile && (
            <FileCardList
              files={filteredFiles}
              searchValue={searchValue}
              onFolderNavigate={handleFolderNavigate}
              onMediaPreview={handleMediaPreview}
              isDark={isDark}
            />
          )}
          {!loading && !error && !isMobile && (
            <FileListTable
              files={filteredFiles}
              searchValue={searchValue}
              onFolderNavigate={handleFolderNavigate}
              onMediaPreview={handleMediaPreview}
              isDark={isDark}
            />
          )}
        </StyledContent>
      </PageInnerLayout>

      <UploadModal
        uploadRoutePath={response?.uploadRoutePath || ''}
        currentBaseUrl={baseUrl}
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
      <ClipboardReadModal
        open={clipboardReadModalVisible}
        content={clipboardReadContent}
        textareaRef={clipboardTextRef}
        onClose={handleCloseClipboardReadModal}
        onCopy={handleCopyFromModal}
      />
      <MediaPreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
      />
    </PageLayout>
  );
};
