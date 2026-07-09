import React, { useState, useCallback, useRef, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Icon, LazyComponent } from '../../../../components/General';
import { AllReducers } from '../../../../reducers';
import { IconPack } from '../../../../components/Icon';
import { ApiApp } from '@icon-park/react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import {
  WebviewComponent,
  WebviewComponentRef,
} from '../../../../components/WebviewComponent';
import { DownloadMusicModal } from './components';
import { useUrlCache } from './hooks';

export const DownloadPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.lyrics);
  const { url, setUrl } = useUrlCache();
  const [isTyping, setTyping] = useState(false);
  const [hist, setHist] = useState<string[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const webviewRef = useRef<WebviewComponentRef>(null);

  const action = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const target = e.target as HTMLElement;
      const x = target?.dataset?.payload;

      if (x === '0') {
        // 刷新页面
        webviewRef.current?.reload();
      } else if (x === '1') {
        const bingUrl = 'https://music.163.com/';
        setHist([url, bingUrl]);
        setUrl(bingUrl);
        setTyping(false);
      } else if (x === '2') {
        const googleUrl = 'https://music.163.com/';
        setHist([url, googleUrl]);
        setUrl(googleUrl);
        setTyping(false);
      } else if (x === '4') {
        // 后退：切换到历史记录中的前一个URL
        if (hist[0] && hist[0] !== url) {
          setUrl(hist[0]);
          setTyping(false);
        }
      } else if (x === '5') {
        // 前进：切换到历史记录中的后一个URL
        if (hist[1] && hist[1] !== url) {
          setUrl(hist[1]);
          setTyping(false);
        }
      } else if (x === '6') {
        const musicUrl = 'https://y.qq.com/';
        setHist([url, musicUrl]);
        setUrl(musicUrl);
        setTyping(false);
      } else if (x === '7') {
        // 打开下载音乐弹框
        setModalVisible(true);
      }
    },
    [url, setUrl, hist],
  );

  const openWebview = useCallback(() => {
    webviewRef.current?.openDevTools();
  }, []);

  const handleCloseModal = useCallback(() => {
    setModalVisible(false);
  }, []);

  const handleUrlChange = useCallback(
    (newUrl: string) => {
      setUrl(newUrl);
      setTyping(false);
      // 更新历史记录，将当前URL添加到历史记录中
      setHist((prevHist) => {
        // 如果新URL与当前URL不同，则更新历史记录
        if (newUrl !== prevHist[1]) {
          return [prevHist[1], newUrl];
        }
        return prevHist;
      });
    },
    [setUrl],
  );

  const showDownloadMusic = useMemo(() => {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname;
      // 条件1: 域名为163.com且query存在id
      if (hostname.includes('163.com')) {
        return url.indexOf('id=') !== -1 && url.indexOf('song') !== -1;
      }

      // 条件2: 域名为qq.com且能识别songDetail后的id
      if (hostname.includes('qq.com')) {
        const pathname = urlObj.pathname;
        // 匹配 /songDetail/ 后面的id格式
        const songDetailMatch = pathname.match(/\/songDetail\/([^\\/]+)/);
        return songDetailMatch !== null && songDetailMatch[1] !== undefined;
      }

      return false;
    } catch (_error) {
      return false;
    }
  }, [url]);

  return (
    <BrowserWrapper>
      <div className="restWindow flex-grow flex flex-col">
        <AddressBarWrapper>
          <Icon
            className="edgenavicon"
            src="left"
            onClick={action}
            payload="4"
            width={14}
            ui
            margin="0 8px"
          />
          <Icon
            className="edgenavicon"
            src="right"
            onClick={action}
            payload="5"
            width={14}
            ui
            margin="0 8px"
          />
          <Icon
            fafa="faRedo"
            onClick={action}
            payload="0"
            width={14}
            margin="0 8px"
          />
          <Icon
            fafa="faHome"
            onClick={action}
            payload="1"
            width={18}
            margin="0 16px"
          />
          <div className="addCont relative flex items-center">
            <AddressInput
              className="w-full h-6 px-4"
              value={url}
              placeholder="当前网址"
              type="text"
              readOnly
            />
            <Icon
              className="z-1 handcr"
              src="cloudMusic"
              ui
              onClick={action}
              payload="2"
              width={14}
              margin="0 10px"
              title="网易云音乐"
            />
            <Icon
              className="z-1 handcr"
              src="tencentMusic"
              ui
              onClick={action}
              payload="6"
              width={14}
              margin="0 10px"
              title="腾讯云音乐"
            />
            {showDownloadMusic && (
              <Icon
                className="z-1 handcr"
                src="downloadMusic"
                ui
                onClick={action}
                payload="7"
                width={14}
                margin="0 10px"
                title="下载当前歌词"
              />
            )}
            <IconPack
              className="cursor-pointer"
              onClick={openWebview}
              Comp={ApiApp}
              color="#f5c53f"
              title="开发者工具"
            />
          </div>
        </AddressBarWrapper>
        <LazyComponent show={!wnapp?.hide}>
          <WebviewComponent
            ref={webviewRef}
            url={url}
            isTyping={isTyping}
            hist={hist}
            isVisible={!wnapp?.hide}
            onUrlChange={handleUrlChange}
          />
        </LazyComponent>
      </div>
      <DownloadMusicModal
        open={modalVisible}
        onClose={handleCloseModal}
        url={url}
      />
    </BrowserWrapper>
  );
};

const BrowserWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;

  .overTool {
    height: 32px;
    background: ${Color.BackgroundSecondary};
    border-bottom: 1px solid ${Color.BorderPrimary};
    align-items: center;
    padding: 0 8px;

    .btab {
      display: flex;
      align-items: center;
      font-size: ${FontSize.Small};
      color: ${Color.TextPrimary};
    }
  }

  .restWindow {
    flex: 1;
    overflow: hidden;
  }
`;

const AddressBarWrapper = styled.div`
  width: 100%;
  height: 40px;
  display: flex;
  align-items: center;
  background: ${Color.BackgroundPrimary};
  border-bottom: 1px solid ${Color.BorderPrimary};
  padding: 0 8px;

  .addCont {
    flex: 1;
    margin: 0 8px;
  }

  .edgenavicon {
    cursor: pointer;
    opacity: 0.7;
    transition: opacity 0.2s;

    &:hover {
      opacity: 1;
    }
  }
`;

const AddressInput = styled.input`
  border: 1px solid ${Color.BorderPrimary};
  border-radius: 4px;
  background: ${Color.BackgroundSecondary};
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Small};
  outline: none;

  &:focus {
    border-color: ${Color.Primary};
  }

  &::placeholder {
    color: ${Color.TextSecondary};
  }
`;
