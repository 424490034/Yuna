import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { SettingMainWrapper } from './layout/SettingMainWrapper';
import { SettingContent } from './layout/Content';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { useResizeDetector } from 'react-resize-detector';

export const Settings = () => {
  const { width, height, ref } = useResizeDetector();

  const [systemSearch, setSystemSearch] = useState<string>();

  const wnapp = useSelector((state: AllReducers) => state.apps.settings);

  const [page, setPage] = useState('System'); // default System
  const [nav, setNav] = useState('');

  return (
    <SettingMainWrapper
      className="settingsApp floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      ref={ref}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={wnapp.icon + 'App'}
    >
      <WindowWrapperConfigProvider
        id={wnapp.icon + 'App'}
        width={width}
        height={height}
      >
        <SettingContent
          systemSearch={systemSearch}
          onSystemSearch={setSystemSearch}
          nav={nav}
          page={page}
          onSetPage={setPage}
          onSetNav={setNav}
        />
      </WindowWrapperConfigProvider>
    </SettingMainWrapper>
  );
};
