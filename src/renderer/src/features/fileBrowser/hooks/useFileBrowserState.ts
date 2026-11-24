/**
 * 文件共享浏览器 — 页面状态与交互 Hook
 * 汇总 URL 参数、主题、移动端断点、分类/搜索、弹窗开关、目录导航等页面级状态
 */
import React, { useCallback, useState } from 'react';
import {
  CategoryKey,
  FileItem,
  FileListResponse,
} from '../types';
import { useFileList } from './useFileList';
import { useThemeMode } from './useThemeMode';
import { useIsMobile } from './useIsMobile';

/**
 * useFileBrowserState 返回类型
 */
interface UseFileBrowserStateResult {
  /** 当前目录 URL 路径 */
  baseUrl: string;
  /** 是否深色模式 */
  isDark: boolean;
  /** 切换主题 */
  toggleTheme: () => void;
  /** 是否移动端窄屏 */
  isMobile: boolean;
  /** 移动端分类抽屉开关 */
  drawerOpen: boolean;
  /** 当前选中分类 */
  activeCategory: CategoryKey;
  /** 搜索关键词 */
  searchValue: string;
  /** 上传弹窗开关 */
  uploadVisible: boolean;
  /** 新建文件夹弹窗开关 */
  newFolderVisible: boolean;
  /** 写入剪贴板弹窗开关 */
  writeClipboardVisible: boolean;
  /** 当前预览文件 */
  previewFile: FileItem | null;
  /** 是否加载中 */
  loading: boolean;
  /** 错误信息 */
  error: unknown;
  /** 原始响应数据 */
  response: FileListResponse | null;
  /** 分类过滤后的文件列表 */
  filteredFiles: FileItem[];
  /** 各分类文件计数 */
  categoryCounts: Partial<Record<CategoryKey, number>>;
  /** 设置搜索关键词 */
  setSearchValue: (value: string) => void;
  /** 设置上传弹窗开关 */
  setUploadVisible: (visible: boolean) => void;
  /** 设置新建文件夹弹窗开关 */
  setNewFolderVisible: (visible: boolean) => void;
  /** 设置写入剪贴板弹窗开关 */
  setWriteClipboardVisible: (visible: boolean) => void;
  /** 设置当前预览文件 */
  setPreviewFile: (file: FileItem | null) => void;
  /** 文件夹导航（SPA 无刷新） */
  handleFolderNavigate: (href: string) => void;
  /** 切换分类（移动端切换后自动关闭抽屉） */
  handleCategoryChange: (category: CategoryKey) => void;
  /** 打开移动端分类抽屉 */
  handleOpenSidebar: () => void;
  /** 关闭移动端分类抽屉 */
  handleCloseSidebar: () => void;
  /** 打开媒体预览 */
  handleMediaPreview: (file: FileItem) => void;
  /** 上传成功后刷新列表 */
  handleUploadSuccess: () => void;
  /** 新建文件夹成功后刷新列表 */
  handleNewFolderSuccess: () => void;
}

/**
 * 页面状态与交互管理 Hook
 */
export const useFileBrowserState = (): UseFileBrowserStateResult => {
  /** 当前目录 URL 路径（随文件夹导航更新） */
  const [baseUrl, setBaseUrl] = useState(() => {
    const params = new URLSearchParams(window.location.search);

    return params.get('baseUrl') || '';
  });

  /** 主题模式管理 */
  const { isDark, toggleTheme } = useThemeMode();

  /** 是否为移动端窄屏 */
  const isMobile = useIsMobile();

  /** 移动端分类抽屉开关 */
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  /** 文件夹导航（SPA 无刷新） */
  const handleFolderNavigate = useCallback(
    (href: string) => {
      // 更新浏览器地址栏（不刷新页面）
      const url = new URL(window.location.href);
      url.searchParams.set('baseUrl', href);
      window.history.pushState(null, '', url.toString());

      // 同步当前目录，供上传/新建文件夹使用同一路径
      setBaseUrl(href);

      // 重新获取新目录数据
      fetch(href);
      setSearchValue('');
    },
    [fetch],
  );

  /** 切换分类（移动端切换后自动关闭抽屉） */
  const handleCategoryChange = useCallback((category: CategoryKey) => {
    setActiveCategory(category);
    setDrawerOpen(false);
  }, []);

  /** 打开移动端分类抽屉 */
  const handleOpenSidebar = useCallback(() => {
    setDrawerOpen(true);
  }, []);

  /** 关闭移动端分类抽屉 */
  const handleCloseSidebar = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  /** 切回桌面布局时复位抽屉状态，避免再次收窄时异常展开 */
  React.useEffect(() => {
    if (!isMobile) {
      setDrawerOpen(false);
    }
  }, [isMobile]);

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

  /** 浏览器前进/后退支持 */
  React.useEffect(() => {
    const handlePopState = (): void => {
      const params = new URLSearchParams(window.location.search);
      const newBaseUrl = params.get('baseUrl') || '';

      setBaseUrl(newBaseUrl);
      if (newBaseUrl) {
        fetch(newBaseUrl);
      }
    };

    window.addEventListener('popstate', handlePopState);

    return () => window.removeEventListener('popstate', handlePopState);
  }, [fetch]);

  return {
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
  };
};
