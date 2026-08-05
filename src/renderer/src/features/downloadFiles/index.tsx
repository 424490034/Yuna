import React from 'react';
import { AllReducers } from '../../reducers';
import { useSelector } from 'react-redux';
import styled from 'styled-components';
import { DownloadFilesTabConfigProvider } from './providers/useDownloadFilesTabConfig';
import { Content } from './layout/Content';
import { DownloadFilesColor } from './styles/DownloadFilesColor';
import MoveSize from '../../components/MoveSize';
import { Sidebar } from './components/Sidebar';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { TotpVerifyGate } from '../../components/TotpVerify/TotpVerifyGate';

export const DownloadFilesPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadFlat);

  const containerId = wnapp.icon + 'App';

  return (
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
      {!wnapp.hide && (
        <TotpVerifyGate>
          <DownloadFilesTabConfigProvider>
            <WindowWrapperConfigProvider id={containerId}>
              <>
                <Sidebar app={wnapp.action} size={wnapp.size} invert />
                <MoveSize app={wnapp.action} />
                <Content action={wnapp.action as string} />
              </>
            </WindowWrapperConfigProvider>
          </DownloadFilesTabConfigProvider>
        </TotpVerifyGate>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  background: ${DownloadFilesColor.MainBackground};
  display: flex;
  flex-direction: row;
`;
