import React, { useCallback, useRef, useState } from 'react';
import { LazyComponent } from '../../../../components/General';
import {
  WebviewComponent,
  WebviewComponentRef,
} from '../../../../components/WebviewComponent';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import styled from 'styled-components';
import { Spinner } from '../../../../components/Spinner';
import { Color } from '../../../../styles/Color';

export const ImageMaxPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.aiAgent);

  // MediaLibrary 浏览器相关状态
  const [mediaLibraryUrl, setMediaLibraryUrl] = useState<string>('');

  const [mediaLibraryHist, setMediaLibraryHist] = useState<string[]>([]);

  const [mediaLibraryIsTyping, setMediaLibraryTyping] =
    useState<boolean>(false);

  const [mediaLibraryLoading, setMediaLibraryLoading] = useState<boolean>(true);

  const webviewRef = useRef<WebviewComponentRef>(null);

  const handleMediaLibraryUrlChange = useCallback((newUrl: string) => {
    setMediaLibraryUrl((current) => {
      setMediaLibraryHist((prevHist) => {
        // 如果是通过“后退/前进”导致的 URL 变化（命中 prev 或 next），不要覆写历史
        if (newUrl === prevHist[0] || newUrl === prevHist[1]) {
          return prevHist;
        }
        // 正常导航：当前成为后退目标，newUrl 成为前进目标
        return [current, newUrl];
      });
      return newUrl;
    });
    setMediaLibraryTyping(false);
  }, []);

  const handleLoadingChange = useCallback((loading: boolean) => {
    setMediaLibraryLoading(loading);
  }, []);

  return (
    <LazyComponent show={!wnapp?.hide}>
      <PageWrapper>
        <WebviewWrapper $visible={!mediaLibraryLoading}>
          <WebviewComponent
            ref={webviewRef}
            url={mediaLibraryUrl}
            isTyping={mediaLibraryIsTyping}
            hist={mediaLibraryHist}
            isVisible={!wnapp?.hide}
            onUrlChange={handleMediaLibraryUrlChange}
            onLoadingChange={handleLoadingChange}
            interceptNewWindow
          />
        </WebviewWrapper>
        <LoadingMask $visible={mediaLibraryLoading}>
          <Spinner loading spinProps={{ size: 'large' }} />
        </LoadingMask>
      </PageWrapper>
    </LazyComponent>
  );
};

const PageWrapper = styled.div`
  width: 100%;
  height: 100%;
  position: relative;
  display: flex;
`;

const WebviewWrapper = styled.div<{ $visible: boolean }>`
  flex: 1;
  height: 100%;
  opacity: ${(props) => (props.$visible ? 1 : 0)};
  transform: translateY(${(props) => (props.$visible ? '0px' : '8px')});
  transition:
    opacity 240ms ease,
    transform 240ms ease;
`;

const LoadingMask = styled.div<{ $visible: boolean }>`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: ${Color.BackgroundPrimary};
  opacity: ${(props) => (props.$visible ? 1 : 0)};
  pointer-events: ${(props) => (props.$visible ? 'auto' : 'none')};
  transition: opacity 200ms ease;
`;
