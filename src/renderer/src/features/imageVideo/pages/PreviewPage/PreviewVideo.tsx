import React, { useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import Hls from 'hls.js';
import Flv from 'flv.js';
import Player from 'nplayer';
import { createIcon } from '../../../videoPlayer/utils/createIcon';
import {
  CogSvg,
  DotSvg,
  FullSvg,
  PlayBigSvg,
  PlaySvg,
  VolumeSvg,
  WebFullSvg,
} from '../../../videoPlayer/consts/videoSvg';
import { useImageVideoTabConfigContext } from '../../providers/useImageVideoTabConfig';

let player: Player | null = null;

const registerIcon = Player.Icon.register;

registerIcon('play', createIcon(PlaySvg));
registerIcon('volume', createIcon(VolumeSvg));
registerIcon('cog', createIcon(CogSvg));
registerIcon('webEnterFullscreen', createIcon(WebFullSvg));
registerIcon('enterFullscreen', createIcon(FullSvg));

export const PreviewVideo = () => {
  const { nowFile } = useImageVideoTabConfigContext();

  const videoRef = useRef<HTMLDivElement>(null);

  const videoElementRef = useRef<HTMLVideoElement>(undefined);

  const handleRegisterVideo = useCallback((initVideoSrc: string) => {
    if (!videoRef.current) {
      return;
    }
    player = new Player({
      src: initVideoSrc,
      themeColor: 'rgba(35,173,229, 1)',
      progressBg: 'rgba(35,173,229, 1)',
      volumeProgressBg: 'rgba(35,173,229, 1)',
      progressDot: createIcon(DotSvg, true)(),
      posterPlayEl: createIcon(PlayBigSvg)(),
      controls: [
        [
          'play',
          'volume',
          'time',
          'spacer',
          'airplay',
          'settings',
          'web-fullscreen',
          'fullscreen',
        ],
        ['progress'],
      ],
    });

    const videoType = initVideoSrc.slice(initVideoSrc.lastIndexOf('.') + 1);
    videoElementRef.current = player.video;
    player.video.autoplay = true;
    player.video.preload = 'auto';

    player.mount(videoRef.current);

    if (videoType === 'm3u8') {
      const hls: Hls = new Hls();
      hls.attachMedia(player.video);
      hls.on(Hls.Events.MEDIA_ATTACHED, function () {
        hls.loadSource(initVideoSrc);
      });
      player.play();
    }
    if (videoType === 'flv') {
      const flvPlayer = Flv.createPlayer({
        type: 'flv',
        url: initVideoSrc,
      });
      flvPlayer.attachMediaElement(player.video);
      flvPlayer.load();
      flvPlayer.play();
      void flvPlayer.destroy;
    }
  }, []);

  const handleInitVideoPlayer = useCallback(
    (videoPath: string) => {
      if (!player) {
        handleRegisterVideo(videoPath);
      } else {
        player.dispose();
        handleRegisterVideo(videoPath);
      }
    },
    [handleRegisterVideo]
  );

  useEffect(() => {
    if (nowFile) {
      handleInitVideoPlayer(nowFile?.path);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowFile]);

  return (
    <Wrapper>
      <Video ref={videoRef} />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
`;

const Video = styled.div`
  width: 100%;
  height: 100%;
`;
