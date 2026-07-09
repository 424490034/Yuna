import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { ChromeMenuConfigConfigProvider } from './providers/useMenuConfig';
import styled from 'styled-components';
import { Body } from './layout';
import { ChromeColor } from './styles/Color';

export const Chrome = () => {
  const wnapp = useSelector((state: AllReducers) => {
    return state.apps.chrome ?? {};
  });

  return (
    <ChromeMenuConfigConfigProvider>
      <Wrapper
        className="msfiles floatTab dpShad"
        data-size={wnapp.size}
        data-max={wnapp.max}
        style={{
          ...(wnapp.size == 'cstm' ? (wnapp.dim as unknown as object) : null),
          zIndex: wnapp.z,
          borderRadius: wnapp.size === 'full' ? 0 : 12,
        }}
        data-hide={wnapp.hide}
        id={wnapp.icon + 'App'}
      >
        <Body />
      </Wrapper>
    </ChromeMenuConfigConfigProvider>
  );
};

const Wrapper = styled.div`
  ${ChromeColor}
`;
