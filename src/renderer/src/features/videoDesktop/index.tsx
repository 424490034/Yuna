import React, { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { DesktopMenuConfigConfigProvider } from './providers/useMenuConfig';
import { Body } from './layout';
import { theme } from 'antd';
import { XProvider } from '@ant-design/x';

export const VideoDesktop = () => {
  /* 根据主题选择 antd 算法 */
  const algorithm = useMemo(() => {
    return theme.darkAlgorithm;
  }, []);

  const wnapp = useSelector((state: AllReducers) => {
    return state.apps.desktops ?? {};
  });

  return (
    <XProvider theme={{ algorithm }}>
      <DesktopMenuConfigConfigProvider>
        <Wrapper
          className="msfiles floatTab dpShad relative"
          data-size={wnapp.size}
          data-max={wnapp.max}
          style={{
            ...(wnapp.size == 'cstm' ? (wnapp.dim as unknown as object) : null),
            zIndex: wnapp.z,
            borderRadius: wnapp.size === 'full' ? 0 : 12,
            minWidth: 800,
            minHeight: 650,
          }}
          data-hide={wnapp.hide}
          id={wnapp.icon + 'App'}
        >
          <Body />
        </Wrapper>
      </DesktopMenuConfigConfigProvider>
    </XProvider>
  );
};

const Wrapper = styled.div``;
