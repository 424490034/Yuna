import React from 'react';
import { ToolBar } from '../../../../components/General';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import { SettingNav } from './SettingNav';
import { SettingBody } from './Body';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';

type SettingContentProps = {
  nav: string;
  page: string;
  onSetPage: (data: string) => void;
  onSetNav: (data: string) => void;
  systemSearch?: string;
  onSystemSearch: (data: string) => void;
};

export const SettingContent = ({
  nav,
  page,
  onSetPage,
  onSetNav,
  systemSearch,
  onSystemSearch,
}: SettingContentProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.settings);

  const { contentWidth } = useWindowWrapperConfigContext();

  return (
    <>
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="设置"
      />
      <div className="windowScreen flex flex-col" data-dock="true">
        <div
          className={`${
            contentWidth !== undefined && contentWidth <= 900
              ? 'min_restWindow'
              : ''
          } restWindow flex-grow flex flex-col`}
        >
          <SettingNav
            systemSearch={systemSearch}
            onSystemSearch={onSystemSearch}
            nav={nav}
            page={page}
            onSetPage={onSetPage}
          />
          <SettingBody
            nav={nav}
            page={page}
            onSetPage={onSetPage}
            onSetNav={onSetNav}
          />
        </div>
      </div>
    </>
  );
};
