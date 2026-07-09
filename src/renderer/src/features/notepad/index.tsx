import React, { useCallback, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { message } from 'antd';
import styled from 'styled-components';
import { AllReducers } from '../../reducers';
import { Color } from '../../styles/Color';
import { openSeleteFile } from '../../utils/ipcRenderer';
import { NotepadChrome } from './components/NotepadChrome';
import { NotepadMenu } from './components/NotepadMenu';
import { useDocumentTabs } from './hooks/useDocumentTabs';
import {
  FileMenuKey,
  NEW_MENU_TO_DOC_TYPE,
} from './consts/menu';
import { DocTypePageMap } from './pages';

/** 记事本应用窗口 */
export const Notepad = (): React.ReactElement => {
  /* 获取记事本窗口状态 */
  const wnapp = useSelector((state: AllReducers) => state.apps.notepad);
  const dispatch = useDispatch();

  /** 窗口容器ID */
  const containerId = wnapp.icon + 'App';

  /** 标签页管理 */
  const {
    tabs,
    activeTabId,
    activeTab,
    createTab,
    switchTab,
    closeTab,
    openFileTab,
    openFileSmart,
  } = useDocumentTabs();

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
      openFileSmart(filePath);
      /** 清除 params 避免重复触发 */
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
          /** 新建子菜单：根据映射获取文档类型并创建标签页 */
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
            openFileTab(filePath);
          }
          break;
        }

        case 'save':
          message.info('编辑器尚未开发，保存功能暂不可用');
          break;

        case 'save-as':
          message.info('编辑器尚未开发，另存为功能暂不可用');
          break;

        case 'save-all':
          message.info('编辑器尚未开发，全部保存功能暂不可用');
          break;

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
    [createTab, openFileTab, closeTab, activeTabId, dispatch, wnapp.action],
  );

  /**
   * 根据 activeTab 的 type 获取对应的页面组件
   * 使用 useMemo 缓存避免不必要的重新渲染
   */
  const ActivePage = useMemo(() => {
    if (!activeTab) return null;
    return DocTypePageMap[activeTab.type];
  }, [activeTab]);

  return (
    <Wrapper
      className="notepad floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={containerId}
    >
      <NotepadChrome
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        invert
        tabs={tabs}
        onSwitchTab={switchTab}
        onCloseTab={closeTab}
        onCreateTab={() => createTab({ type: 'txt' })}
      />
      <MenuBarRow>
        <NotepadMenu onFileMenuClick={handleFileMenuClick} />
      </MenuBarRow>
      <div className="windowScreen flex flex-col" data-dock="true">
        <div className="restWindow h-full flex-grow">
          {ActivePage && activeTab ? (
            <ActivePage docType={activeTab.type} />
          ) : (
            <EmptyContent />
          )}
        </div>
      </div>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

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
