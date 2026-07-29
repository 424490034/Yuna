/**
 * Notepad - 记事本应用入口
 *
 * 仅负责组装：读取窗口状态 → 包裹 Provider → 渲染 NotepadContent。
 * 所有页面逻辑（标签页管理、文件操作、快捷键等）位于 NotepadContent。
 */
import React from 'react';
import { useSelector } from 'react-redux';
import styled from 'styled-components';
import { AllReducers } from '../../reducers';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { NotepadContent } from './NotepadContent';
import { XProvider } from '@ant-design/x';
import { ConfigProvider, theme } from 'antd';

/** 记事本应用窗口 */
export const Notepad = (): React.ReactElement<any> => {
  const wnapp = useSelector((state: AllReducers) => state.apps.notepad);

  /** 窗口容器 ID，用于弹框挂载定位 */
  const containerId = wnapp.icon + 'App';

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
      {!wnapp.hide && (
        <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
          <XProvider theme={{ algorithm: theme.darkAlgorithm }}>
            <WindowWrapperConfigProvider id={containerId}>
              <NotepadContent />
            </WindowWrapperConfigProvider>
          </XProvider>
        </ConfigProvider>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div``;
