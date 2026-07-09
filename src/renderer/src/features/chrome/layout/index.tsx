import React from 'react';
import { VideoPlayerToolBar } from '../../videoPlayer/layout';
import { useChromeMenuConfigContext } from '../providers/useMenuConfig';
import { Content } from './Content';

export const Body = () => {
  const { chromeApp } = useChromeMenuConfigContext();

  return (
    <>
      <VideoPlayerToolBar
        app={chromeApp.action}
        icon={chromeApp.icon}
        size={chromeApp.size}
        name="谷歌浏览器"
        invert
      />
      {!chromeApp.hide && chromeApp.action && (
        <Content action={chromeApp.action} />
      )}
    </>
  );
};
