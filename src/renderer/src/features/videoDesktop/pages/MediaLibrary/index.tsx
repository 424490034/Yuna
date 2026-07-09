import React, { useRef } from 'react';
import { LazyComponent } from '../../../../components/General';
import {
  WebviewComponent,
  WebviewComponentRef,
} from '../../../../components/WebviewComponent';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';

export const MediaLibraryPage = () => {
  const {
    desktopApp,
    mediaLibraryUrl,
    mediaLibraryIsTyping,
    mediaLibraryHist,
    handleMediaLibraryUrlChange,
  } = useDesktopMenuConfigContext();
  const webviewRef = useRef<WebviewComponentRef>(null);

  return (
    <LazyComponent show={!desktopApp?.hide}>
      <WebviewComponent
        ref={webviewRef}
        url={mediaLibraryUrl}
        isTyping={mediaLibraryIsTyping}
        hist={mediaLibraryHist}
        isVisible={!desktopApp?.hide}
        onUrlChange={handleMediaLibraryUrlChange}
        interceptNewWindow
      />
    </LazyComponent>
  );
};
