import React, { useMemo } from 'react';
import styled from 'styled-components';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { ToolBar } from '../edgeElectron/layout/ToolBar';
import { DLNAWorkspace } from './components/DLNAWorkspace';

// 乐享投屏页面
export const DLNAScreenPage = () => {
  // 投屏应用窗口状态
  const wnapp = useSelector((state: AllReducers) => state.apps.DLNAScreen);

  // 应用窗口容器标识
  const containerId = wnapp.icon + 'App';

  // 页面内容缓存
  const memoizedContent = useMemo(() => {
    if (wnapp.hide) {
      return <></>;
    }

    return (
      <>
        <ToolBar
          app={wnapp.action}
          icon={wnapp.icon}
          size={wnapp.size}
          name="乐享投屏"
          invert
        />
        <DLNAWorkspace />
      </>
    );
  }, [wnapp.action, wnapp.hide, wnapp.icon, wnapp.size]);

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size === 'cstm' ? wnapp.dim : null),
        borderRadius: wnapp.size === 'full' ? 0 : 12,
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={containerId}
    >
      {memoizedContent}
    </Wrapper>
  );
};

// 应用窗口外壳
const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: visible;
`;
