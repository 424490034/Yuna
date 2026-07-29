/**
 * NotepadContent - 记事本核心逻辑组件
 *
 * 包含标签页管理、文件操作（打开/保存/另存为/全部保存）、
 * Markdown 语法检测、快捷键绑定等所有页面逻辑。
 * 由 Notepad 组件在 Provider 内部渲染。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { message, Modal } from 'antd';
import styled from 'styled-components';
import { AllReducers } from '../../reducers';
import { Color } from '../../styles/Color';
import { openSeleteFile, showSaveDialog } from '../../utils/ipcRenderer';
import { useReadFile, useWriteFile } from './apis/file';
import { NotepadChrome } from './components/NotepadChrome';
import { NotepadMenu } from './components/NotepadMenu';
import { NotepadSearchOverlay } from './components/NotepadSearch';
import { NotepadThemeProvider } from './context/NotepadThemeProvider';
import { useDocumentTabs } from './hooks/useDocumentTabs';
import { FileMenuKey, EditMenuKey, NEW_MENU_TO_DOC_TYPE } from './consts/menu';
import { DocTypePageMap } from './pages';
import type { EditorCommands, SearchOptions } from './types/document';

/**
 * 检测文本内容是否包含 Markdown 语法
 * 用于保存 .txt 文件时提示用户是否应改为 .md 格式
 */
const detectMarkdownSyntax = (content: string): boolean => {
  const lines = content.split('\n');

  const patterns: RegExp[] = [
    /^#{1,6}\s+/m,
    /^\s*[-*+]\s+/m,
    /^\s*\d+\.\s+/m,
    />\s+/m,
    /```/m,
    /^---$/m,
    /\*\*.*\*\*/,
    /__.*__/,
    /\[.+?\]\(.+?\)/,
    /!\[.+?\]\(.+?\)/,
    /^\|.+\|/m,
    /^[-|][-\s|]+$/m,
  ];

  return patterns.some((pattern) => pattern.test(lines.join('\n')));
};

/**
 * NotepadContent - 记事本内容组件
 *
 * 在 Provider 内部渲染，使用 Redux、DocumentTabs 管理标签页和文件操作。
 */
export const NotepadContent = (): React.ReactElement<any> => {
  const wnapp = useSelector((state: AllReducers) => state.apps.notepad);
  const dispatch = useDispatch();

  /** 窗口容器 ID */
  const containerId = wnapp.icon + 'App';

  /** 编辑器命令 ref，由当前激活的页面组件注册 */
  const editorRef = useRef<EditorCommands | null>(null);

  /** 查找面板是否可见 */
  const [searchVisible, setSearchVisible] = useState(false);
  /** 查找结果索引 */
  const [resultIndex, setResultIndex] = useState(-1);
  /** 查找结果总数 */
  const [resultCount, setResultCount] = useState(-1);
  /** 查找选项 */
  const searchOptionsRef = useRef<SearchOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });

  /** 标签页管理 */
  const {
    tabs,
    activeTabId,
    activeTab,
    createTab,
    switchTab,
    closeTab,
    updateTabContent,
    markTabSaved,
    openFileSmart,
  } = useDocumentTabs();

  /** 文件读写 hooks（manual 模式，由 handleFileMenuClick 触发） */
  const [, readFileReq] = useReadFile();
  const [, writeFileReq] = useWriteFile();

  /** 启动时创建首个标签页 */
  useEffect(() => {
    if (tabs.length === 0 && !wnapp.hide) {
      createTab({ type: 'txt' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.length, wnapp.hide]);

  /** 监听系统右键菜单传入的文件路径 */
  useEffect(() => {
    const filePath = wnapp.params?.filePath;

    if (typeof filePath === 'string' && filePath) {
      (async () => {
        try {
          const res = await readFileReq({ data: { filePath } });
          const data = res.data;
          if (data.success) {
            openFileSmart(filePath, data.content);
          } else {
            openFileSmart(filePath);
          }
        } catch {
          openFileSmart(filePath);
        }
      })();
      dispatch({ type: wnapp.action, payload: 'restParams' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wnapp.params, wnapp.action]);

  /** 处理文件菜单点击 */
  const handleFileMenuClick = useCallback(
    async (key: FileMenuKey) => {
      switch (key) {
        case 'new-txt':
        case 'new-markdown':
        case 'new-work': {
          const docType = NEW_MENU_TO_DOC_TYPE[key];
          if (docType) {
            createTab({ type: docType });
          }
          break;
        }

        case 'open': {
          const filePath = await openSeleteFile('', {
            title: '打开文件',
            filters: [
              { name: '文本文件', extensions: ['txt'] },
              { name: 'Markdown', extensions: ['md', 'markdown'] },
              { name: 'Work 文件', extensions: ['work'] },
              { name: '所有文件', extensions: ['*'] },
            ],
            properties: ['openFile'],
          });

          if (filePath) {
            try {
              const res = await readFileReq({ data: { filePath } });
              const data = res.data;
              if (data.success) {
                openFileSmart(filePath, data.content);
              } else {
                message.error(`读取文件失败: ${data.error}`);
              }
            } catch (err) {
              message.error(`读取文件失败: ${(err as Error).message}`);
            }
          }
          break;
        }

        case 'save': {
          if (!activeTab) break;
          try {
            if (activeTab.filePath) {
              const res = await writeFileReq({ data: { filePath: activeTab.filePath, content: activeTab.content } });
              const result = res.data as { success: boolean; error?: string };
              if (result.success) {
                markTabSaved(activeTab.id);
              } else {
                message.error(`保存失败: ${result.error}`);
              }
            } else {
              let defaultPath = activeTab.title;
              if (
                activeTab.type === 'txt' &&
                detectMarkdownSyntax(activeTab.content)
              ) {
                const confirmMd = await new Promise<boolean>((resolve) => {
                  Modal.confirm({
                    title: '检测到 Markdown 语法',
                    content:
                      '当前内容包含 Markdown 格式标记。是否保存为 .md 文件？点击"否"将继续保存为 .txt。',
                    okText: '保存为 .md',
                    cancelText: '仍保存为 .txt',
                    getContainer: () =>
                      document.getElementById(containerId) as HTMLElement,
                    onOk: () => resolve(true),
                    onCancel: () => resolve(false),
                  });
                });
                if (confirmMd) {
                  const dotIndex = defaultPath.lastIndexOf('.');
                  defaultPath =
                    dotIndex > 0
                      ? defaultPath.slice(0, dotIndex) + '.md'
                      : defaultPath + '.md';
                }
              }
              const dialogResult = await showSaveDialog({
                defaultPath,
                filters: [
                  { name: '文本文件', extensions: ['txt'] },
                  { name: 'Markdown', extensions: ['md', 'markdown'] },
                  { name: '所有文件', extensions: ['*'] },
                ],
              });
              if (dialogResult.success && dialogResult.filePath) {
                const res = await writeFileReq({ data: { filePath: dialogResult.filePath, content: activeTab.content } });
                const result = res.data as { success: boolean; error?: string };
                if (result.success) {
                  markTabSaved(activeTab.id, dialogResult.filePath);
                } else {
                  message.error(`保存失败: ${result.error}`);
                }
              }
            }
          } catch (err) {
            message.error(`保存失败: ${(err as Error).message}`);
          }
          break;
        }

        case 'save-as': {
          if (!activeTab) break;
          try {
            const dialogResult = await showSaveDialog({
              defaultPath: activeTab.title,
              filters: [
                { name: '文本文件', extensions: ['txt'] },
                { name: 'Markdown', extensions: ['md', 'markdown'] },
                { name: '所有文件', extensions: ['*'] },
              ],
            });
            if (dialogResult.success && dialogResult.filePath) {
              const res = await writeFileReq({ data: { filePath: dialogResult.filePath, content: activeTab.content } });
              const result = res.data as { success: boolean; error?: string };
              if (result.success) {
                markTabSaved(activeTab.id, dialogResult.filePath);
              } else {
                message.error(`保存失败: ${result.error}`);
              }
            }
          } catch (err) {
            message.error(`保存失败: ${(err as Error).message}`);
          }
          break;
        }

        case 'save-all': {
          const dirtyTabs = tabs.filter((t) => t.isDirty);
          for (const tab of dirtyTabs) {
            try {
              if (tab.filePath) {
                const res = await writeFileReq({ data: { filePath: tab.filePath, content: tab.content } });
                const result = res.data as { success: boolean; error?: string };
                if (result.success) {
                  markTabSaved(tab.id);
                } else {
                  message.error(`保存 "${tab.title}" 失败: ${result.error}`);
                }
              } else {
                const dialogResult = await showSaveDialog({
                  defaultPath: tab.title,
                });
                if (dialogResult.success && dialogResult.filePath) {
                  const res = await writeFileReq({ data: { filePath: dialogResult.filePath, content: tab.content } });
                  const result = res.data as {
                    success: boolean;
                    error?: string;
                  };
                  if (result.success) {
                    markTabSaved(tab.id, dialogResult.filePath);
                  } else {
                    message.error(
                      `保存 "${tab.title}" 失败: ${result.error}`,
                    );
                  }
                }
              }
            } catch (err) {
              message.error(
                `保存 "${tab.title}" 失败: ${(err as Error).message}`,
              );
            }
          }
          break;
        }

        case 'close-tab':
          if (activeTabId) {
            closeTab(activeTabId);
          }
          break;

        case 'exit':
          dispatch({ type: wnapp.action, payload: 'close' });
          break;

        default:
          break;
      }
    },
    [createTab, closeTab, activeTab, activeTabId, tabs, markTabSaved, containerId, dispatch, wnapp.action, readFileReq, writeFileReq, openFileSmart],
  );

  /** 当前查找查询字符串 ref */
  const currentSearchQueryRef = useRef('');

  /** 处理编辑菜单点击 */
  const handleEditMenuClick = useCallback(
    (key: EditMenuKey) => {
      switch (key) {
        case 'undo':
          editorRef.current?.undo();
          break;
        case 'redo':
          editorRef.current?.redo();
          break;
        case 'cut':
          document.execCommand('cut');
          break;
        case 'copy':
          document.execCommand('copy');
          break;
        case 'paste':
          document.execCommand('paste');
          break;
        case 'select-all':
          document.execCommand('selectAll');
          break;
        case 'find':
          setSearchVisible(true);
          setResultIndex(-1);
          setResultCount(-1);
          break;
      }
    },
    [],
  );

  /**
   * 查找下一个匹配项
   * 先调用编辑器查找，再根据结果更新状态
   */
  const handleFindNext = useCallback((query: string) => {
    currentSearchQueryRef.current = query;
    if (!query.trim()) {
      setResultIndex(-1);
      setResultCount(-1);
      return;
    }
    editorRef.current?.findNext(query);
  }, []);

  /**
   * 查找上一个匹配项
   */
  const handleFindPrev = useCallback((query: string) => {
    currentSearchQueryRef.current = query;
    if (!query.trim()) {
      return;
    }
    editorRef.current?.findPrev(query);
  }, []);

  /**
   * 查找选项变化时同步到编辑器
   */
  const handleSearchOptionsChange = useCallback(
    (options: SearchOptions) => {
      searchOptionsRef.current = options;
      editorRef.current?.setSearchOptions(options);
      // 如果有查询内容，重新搜索
      if (currentSearchQueryRef.current.trim()) {
        editorRef.current?.findNext(currentSearchQueryRef.current);
      }
    },
    [],
  );

  /**
   * 查找结果回调，由编辑器在搜索完成后调用
   */
  const handleSearchResult = useCallback(
    (index: number, count: number) => {
      setResultIndex(index);
      setResultCount(count);
    },
    [],
  );

  /**
   * 关闭查找面板
   */
  const handleFindClose = useCallback(() => {
    setSearchVisible(false);
    setResultIndex(-1);
    setResultCount(-1);
    searchOptionsRef.current = { caseSensitive: false, wholeWord: false, regex: false };
    currentSearchQueryRef.current = '';
    editorRef.current?.findClose();
  }, []);

  /** 保存快捷键（Ctrl+S / Cmd+S） */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      /** 窗口隐藏时不处理快捷键 */
      if (wnapp.hide) return;

      const isCtrl = e.ctrlKey || e.metaKey;

      /** Ctrl+S 保存 */
      if (isCtrl && e.key === 's') {
        e.preventDefault();
        handleFileMenuClick('save');
        return;
      }

      /** 编辑快捷键 */
      if (isCtrl) {
        switch (e.key) {
          case 'z':
            e.preventDefault();
            if (e.shiftKey) {
              editorRef.current?.redo();
            } else {
              editorRef.current?.undo();
            }
            break;
          case 'y':
            e.preventDefault();
            editorRef.current?.redo();
            break;
          case 'x':
            e.preventDefault();
            document.execCommand('cut');
            break;
          case 'c':
            e.preventDefault();
            document.execCommand('copy');
            break;
          case 'v':
            e.preventDefault();
            document.execCommand('paste');
            break;
          case 'a':
            e.preventDefault();
            document.execCommand('selectAll');
            break;
          case 'f':
            e.preventDefault();
            setSearchVisible(true);
            setResultIndex(-1);
            setResultCount(-1);
            break;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleFileMenuClick, wnapp.hide]);

  /**
   * 根据 activeTab 的 type 获取对应的页面组件
   */
  const ActivePage = useMemo(() => {
    if (!activeTab) return null;
    return DocTypePageMap[activeTab.type];
  }, [activeTab]);

  return (
    <NotepadThemeProvider>
      <NotepadChrome
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        invert
        tabs={tabs}
        onSwitchTab={switchTab}
        onCloseTab={closeTab}
        onCreateTab={createTab}
      />
      <MenuBarRow>
        <NotepadMenu onFileMenuClick={handleFileMenuClick} onEditMenuClick={handleEditMenuClick} />
      </MenuBarRow>
      <div className="windowScreen flex flex-col" data-dock="true">
        <SearchWrapper className="restWindow h-full flex-grow">
          {ActivePage && activeTab ? (
            <ActivePage
              key={activeTab.id}
              docType={activeTab.type}
              tabId={activeTab.id}
              content={activeTab.content}
              onContentChange={updateTabContent}
              editorRef={editorRef}
              onSearchResult={handleSearchResult}
            />
          ) : (
            <EmptyContent />
          )}
          <NotepadSearchOverlay
            visible={searchVisible}
            onClose={handleFindClose}
            onFindNext={handleFindNext}
            onFindPrev={handleFindPrev}
            resultIndex={resultIndex}
            resultCount={resultCount}
            onSearchOptionsChange={handleSearchOptionsChange}
          />
        </SearchWrapper>
      </div>
    </NotepadThemeProvider>
  );
};

/**
 * 菜单栏独立行容器
 */
const MenuBarRow = styled.div`
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 8px;
  background-color: ${Color.EdgeToolbarBackground};
  flex-shrink: 0;
`;

/**
 * 空内容占位区域
 */
const EmptyContent = styled.div`
  width: 100%;
  height: 100%;
`;

/**
 * 查找面板包装容器
 * 提供相对定位，使查找面板可以绝对定位在编辑器区域右上角
 */
const SearchWrapper = styled.div`
  position: relative;
  overflow: hidden;
`;
