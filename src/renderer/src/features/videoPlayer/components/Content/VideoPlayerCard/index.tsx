import React, { useCallback } from 'react';
import { useVideoStatConfigContext } from '../../../providers/useVideoStatConfig';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { VideoPlayers } from './components/VideoPlayers';
import { VideoEmptyCard } from './components/VideoEmptyCard';
import { FileDragger } from '../../../../../components/FileDragger';
import { VideoPlayerType } from '../../../../../consts/video';
import { useMessage } from '../../../../../hooks/useMessage';
import { getUUid } from '../../../../../utils/uuid';
import { IconPack } from '../../../../../components/Icon';
import { Right } from '@icon-park/react';
import { FontSize } from '../../../../../styles/FontSize';

type VideoPlayerCardProps = {
  onOpenVideoListCard: () => void;
};

export const VideoPlayerCard = ({
  onOpenVideoListCard,
}: VideoPlayerCardProps) => {
  const { info, error } = useMessage();

  const { videoData, onCheckoutVideoList, onStartPlayer } =
    useVideoStatConfigContext();

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      const files = Array.from(e.dataTransfer.files);
      const list: { path: string; id: string; name: string }[] = [];

      for (const item of files) {
        const name = item.name;
        const type = name.slice(name.lastIndexOf('.'));
        const isSupported = VideoPlayerType.findIndex((t) => t === type) >= 0;

        if (isSupported) {
          const path = window.electron?.utils.onQueryFilePath(item);
          if (path) {
            list.push({
              path,
              id: getUUid(),
              name: item.name,
            });
          }
        }
      }

      if (list.length === 0) {
        error('未查询到支持转码格式视频');
        return;
      }

      if (files.length !== list.length) {
        info('转码格式仅支持mp4/mkv/flv/m4a/wav,已自动移除不兼容视频');
      }

      onCheckoutVideoList(list);
      onStartPlayer(list[0]);
    },
    [error, info, onCheckoutVideoList, onStartPlayer],
  );

  return (
    <Wrapper>
      <FileDragger
        accept=".flv,.mp4,.m3u8,.mkv,.avi,.wmv,.mp3"
        onDrop={handleDrop}
        style={{
          flex: 1,
          overflow: 'hidden',
          borderRadius: 0,
        }}
      >
        <ContentWrapper>
          <VideoWrapper>
            {videoData ? <VideoPlayers /> : <VideoEmptyCard />}
          </VideoWrapper>
          <RightContent onClick={onOpenVideoListCard}>
            <IconPack Comp={Right} size={FontSize.XXXXXLarge} />
          </RightContent>
        </ContentWrapper>
      </FileDragger>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  display: flex;
  overflow: hidden;
`;

const VideoWrapper = styled.div`
  flex: 1;
  display: flex;
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
`;

const ContentWrapper = styled.div`
  background-color: ${Color.VideoBackground};
  width: 100%;
  height: 100%;
  display: flex;
  position: relative;
`;

const RightContent = styled.div`
  width: 27px;
  height: 52px;
  background-color: ${Color.VideoRightBackground};
  position: absolute;
  top: calc(50% - 40px);
  right: 0;
  border-top-left-radius: 15px;
  border-bottom-left-radius: 15px;
  font-size: ${FontSize.XXXXXLarge};
  color: ${Color.White};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
`;
