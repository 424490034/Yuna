import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { ToolBar, Content } from './layout';
import { UseProjectTabConfigProvider } from './providers/useTabConfig';

export const ProjectPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.project);

  const containerId = wnapp.icon + 'App';

  return (
    <UseProjectTabConfigProvider>
      <Wrapper
        className="msfiles floatTab dpShad relative"
        data-size={wnapp.size}
        data-max={wnapp.max}
        style={{
          ...(wnapp.size == 'cstm' ? wnapp.dim : null),
          borderRadius: wnapp.size === 'full' ? 0 : 12,
          zIndex: wnapp.z,
        }}
        data-hide={wnapp.hide}
        id={containerId}
      >
        <ToolBar
          app={wnapp.action}
          icon={wnapp.icon}
          size={wnapp.size}
          name="项目管理"
          invert
        />
        {!wnapp.hide && <Content action={wnapp.action as string} />}
      </Wrapper>
    </UseProjectTabConfigProvider>
  );
};
const Wrapper = styled.div``;
