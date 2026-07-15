import { useCallback, useState } from 'react';
import { NotepadTab, CreateTabParams } from '../types/document';
import { inferDocTypeFromExt, DOC_TYPE_DEFAULT_TITLE } from '../consts/menu';

/**
 * 生成唯一标识
 */
const generateId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).substring(2, 8);

/**
 * 从文件路径提取文件名
 */
const getFileName = (filePath: string): string => {
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || '无标题';
};

/**
 * 多标签页管理 Hook
 * 负责标签页的创建、切换、关闭、内容更新
 */
export const useDocumentTabs = () => {
  /** 标签页列表 */
  const [tabs, setTabs] = useState<NotepadTab[]>([]);

  /** 当前激活标签页ID */
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  /** 创建新标签页 */
  const createTab = useCallback((params?: CreateTabParams): string => {
    const id = generateId();
    /** 文档类型对应的默认标题 */
    const docType = params?.type || 'txt';
    const defaultTitle = DOC_TYPE_DEFAULT_TITLE[docType];
    const newTab: NotepadTab = {
      id,
      title: params?.title || defaultTitle,
      type: docType,
      content: params?.content || '',
      filePath: params?.filePath,
      isDirty: false,
      isActive: true,
      createdAt: Date.now(),
    };

    setTabs((prev) =>
      prev.map((tab) => ({ ...tab, isActive: false })).concat(newTab),
    );
    setActiveTabId(id);

    return id;
  }, []);

  /** 切换标签页 */
  const switchTab = useCallback((tabId: string) => {
    setTabs((prev) =>
      prev.map((tab) => ({ ...tab, isActive: tab.id === tabId })),
    );
    setActiveTabId(tabId);
  }, []);

  /** 关闭标签页 */
  const closeTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        const filtered = prev.filter((tab) => tab.id !== tabId);
        const wasActive = prev.find((tab) => tab.id === tabId)?.isActive;

        if (wasActive && filtered.length > 0) {
          const nextTab = filtered[filtered.length - 1];
          setActiveTabId(nextTab.id);
          return filtered.map((tab) => ({
            ...tab,
            isActive: tab.id === nextTab.id,
          }));
        }

        if (filtered.length === 0) {
          setActiveTabId(null);
        }

        return filtered.map((tab) => ({ ...tab, isActive: false }));
      });
    },
    [],
  );

  /** 更新标签页内容 */
  const updateTabContent = useCallback((tabId: string, content: string) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === tabId
          ? { ...tab, content, isDirty: true }
          : tab,
      ),
    );
  }, []);

  /** 标记标签页已保存 */
  const markTabSaved = useCallback(
    (tabId: string, filePath?: string) => {
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== tabId) return tab;

          const title = filePath
            ? getFileName(filePath)
            : tab.title;

          return {
            ...tab,
            filePath: filePath || tab.filePath,
            isDirty: false,
            title,
          };
        }),
      );
    },
    [],
  );

  /** 从文件路径创建标签页（根据后缀推断类型） */
  const openFileTab = useCallback(
    (filePath: string): string => {
      const title = getFileName(filePath);
      const type = inferDocTypeFromExt(filePath);

      return createTab({ title, type, filePath });
    },
    [createTab],
  );

  /**
   * 智能打开文件
   * 如果只有一个占位标签页(无内容/无文件路径/未修改)，则复用该标签页
   * 否则创建新标签页
   * @param content - 可选的文件内容，传入时一并填充
   */
  const openFileSmart = useCallback(
    (filePath: string, content?: string): string => {
      const title = getFileName(filePath);
      const type = inferDocTypeFromExt(filePath);

      /** 判断是否只有一个占位标签页 */
      const isPlaceholderOnly =
        tabs.length === 1 &&
        !tabs[0].content &&
        !tabs[0].filePath &&
        !tabs[0].isDirty;

      if (isPlaceholderOnly) {
        const placeholderId = tabs[0].id;
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === placeholderId
              ? { ...tab, title, type, filePath, content: content ?? tab.content, isDirty: false }
              : tab,
          ),
        );
        return placeholderId;
      }

      return createTab({ title, type, filePath, content });
    },
    [tabs, createTab],
  );

  /** 获取当前激活的标签页 */
  const activeTab = tabs.find((tab) => tab.id === activeTabId) || null;

  return {
    tabs,
    activeTabId,
    activeTab,
    createTab,
    switchTab,
    closeTab,
    updateTabContent,
    markTabSaved,
    openFileTab,
    openFileSmart,
  };
};
