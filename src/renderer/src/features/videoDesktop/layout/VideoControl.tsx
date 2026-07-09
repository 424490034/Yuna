import React, { useCallback, useMemo, useState, useEffect } from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../styles/videoDesktopColor';
import { useDebouncedCallback } from 'use-debounce';
import { Popover, Slider } from 'antd';
import {
  DesktopPlayPattern,
  DesktopPlayPatternDict,
  DesktopPlayPatternIcon,
  DesktopPlayPatternOptions,
} from '../consts/desktopPlayPattern';
import { IconPack } from '../../../components/Icon';
import { useDesktopMenuConfigContext } from '../providers/useMenuConfig';
import { DesktopPlayIcon, DesktopPlayKeys } from '../consts/desktopPlay';
import {
  useDesktopVideoLastCheckout,
  useDesktopVideoNextCheckout,
  useWallpaperBackOrFastForwardVideos,
} from '../apis/control';
import { Equalizer } from './Equalizer';
import { VideoList } from './VideoList';
import { DoubleLeft, DoubleRight } from '@icon-park/react';

type VideoControlProps = {
  isLock: boolean;
  setLock: (isLock: boolean) => void;
};

export const VideoControl = ({ isLock, setLock }: VideoControlProps) => {
  const [isShow, setShow] = useState(false);

  const [, backOrFastForwardFetch] = useWallpaperBackOrFastForwardVideos();

  const {
    control,
    handleUpdateControl,
    handleRefreshControl,
    playListData = { list: [] },
    wallpaperInfo,
  } = useDesktopMenuConfigContext();

  const [playVolume, setPlayVolume] = useState(control.playVolume || 0);

  const [, lastVideoFetch] = useDesktopVideoLastCheckout();

  const [, nextVideoFetch] = useDesktopVideoNextCheckout();

  const handleMouseEnter = () => {
    setShow(true);
  };

  const handleMouseLeave = () => {
    setShow(false);
  };

  const handleLock = useCallback(() => {
    setLock(!isLock);
  }, [isLock, setLock]);

  const sortPattern = useMemo(() => {
    return {
      icon: DesktopPlayPatternIcon[control.playPattern],
      title: DesktopPlayPatternDict[control.playPattern],
    };
  }, [control]);

  const handlePlayPattern = useCallback(
    (data: DesktopPlayPattern) => {
      handleUpdateControl({
        playPattern: data,
      });
    },
    [handleUpdateControl],
  );

  const debouncedUpdateVolume = useDebouncedCallback(
    async (data: number) => {
      await handleUpdateControl({
        playVolume: data,
      });
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleSliderChange = useCallback(
    async (data: number) => {
      setPlayVolume(data);
      debouncedUpdateVolume(data);
    },
    [debouncedUpdateVolume],
  );

  const handleLastVideo = useDebouncedCallback(
    () => {
      lastVideoFetch();
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleNextVideo = useDebouncedCallback(
    () => {
      nextVideoFetch();
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handlePlayOrPause = useDebouncedCallback(
    () => {
      handleUpdateControl({
        playStatus:
          control.playStatus === DesktopPlayKeys.Pause
            ? DesktopPlayKeys.Play
            : DesktopPlayKeys.Pause,
      });
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleBack = useDebouncedCallback(
    async () => {
      await backOrFastForwardFetch({
        data: {
          type: 'back',
        },
      });
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleFastForward = useDebouncedCallback(
    async () => {
      await backOrFastForwardFetch({
        data: {
          type: 'next',
        },
      });
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const playListName = useMemo(() => {
    if (
      control.wallpaperPlayerListPattern === undefined ||
      control.wallpaperPlayerListPattern === 'initPlayer'
    ) {
      return '默认合辑';
    }
    return (
      playListData.list.filter(
        (item) => item.id === control.wallpaperPlayerListPattern,
      )?.[0]?.name ?? ''
    );
  }, [control.wallpaperPlayerListPattern, playListData.list]);

  useEffect(() => {
    if (
      control &&
      control.playVolume !== undefined &&
      control.playVolume !== playVolume
    ) {
      setPlayVolume(control.playVolume);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control]);
  return (
    <Wrapper onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}>
      <LockWrapper className={isLock || isShow ? 'before_footer_control' : ''}>
        <FootKnockWrapper
          style={{
            top: isLock || isShow ? -50 : 0,
          }}
        >
          <div
            className={isLock ? 'foot_knock_on' : 'foot_knock_off'}
            onClick={handleLock}
          />
        </FootKnockWrapper>
      </LockWrapper>
      <FooterWrapper className={isLock || isShow ? 'show' : ''}>
        <FooterInfo
          style={{
            marginLeft: 32,
          }}
        >
          <li className="li-footportrait">
            <img src="img/icon/videoDesktop/user.png" />
          </li>
          <li
            style={{
              marginLeft: 10,
            }}
          >
            <div className="ellipsis title">
              <span style={{ marginRight: 8 }}>当前合辑:</span>
              <span>{playListName}</span>
            </div>
            <div className="ellipsis title">
              <span style={{ marginRight: 8 }}>当前壁纸:</span>
              <span>{wallpaperInfo?.name || '-'}</span>
            </div>
          </li>
        </FooterInfo>
        <ControlInfo>
          <li title="上一壁纸">
            <img
              src="img/icon/videoDesktop/thelastsonghover.png"
              onClick={handleLastVideo}
            />
          </li>
          <li
            style={{
              marginLeft: 12,
            }}
            onClick={handleBack}
            title="后退30s"
          >
            <IconPack
              Comp={DoubleLeft}
              size={20}
              color={VideoDesktopColor.IconColor}
            />
          </li>
          <li
            style={{
              margin: '0 30px',
            }}
          >
            {control.playStatus && (
              <img
                src={DesktopPlayIcon[control.playStatus]}
                onClick={handlePlayOrPause}
              />
            )}
          </li>
          <li
            style={{
              marginRight: 12,
            }}
            title="快进30s"
            onClick={handleFastForward}
          >
            <IconPack
              Comp={DoubleRight}
              size={20}
              color={VideoDesktopColor.IconColor}
            />
          </li>
          <li title="下一壁纸">
            <img
              src="img/icon/videoDesktop/thenexthover.png"
              onClick={handleNextVideo}
            />
          </li>
          <li
            style={{
              marginLeft: 73,
            }}
            onClick={handleFastForward}
          >
            <img src="img/icon/videoDesktop/volumehover.png" />
          </li>
          <li
            style={{
              margin: '0 13px 0 10px',
              width: 120,
            }}
          >
            <Slider
              value={playVolume}
              tooltip={{
                destroyOnHidden: true,
              }}
              styles={{
                tracks: {
                  background:
                    'linear-gradient(to right, #009CFF 0%, #00FAFF 100%)',
                  height: '4px',
                },
                rail: {
                  backgroundColor: '#d9d9d9',
                  height: '4px',
                },
              }}
              onChange={handleSliderChange}
            />
          </li>
          {control?.wallpaperIds && control.wallpaperIds.length > 1 && (
            <Equalizer
              onRefreshControl={handleRefreshControl}
              control={control}
              defaultVolume={control.playVolume}
            />
          )}
          <li>
            <Popover
              placement="top"
              color={VideoDesktopColor.background}
              trigger="click"
              zIndex={10}
              content={
                <PopoverWrapper>
                  {DesktopPlayPatternOptions.map((item) => {
                    return (
                      <PopoverCardWrapper
                        onClick={() => handlePlayPattern(item.value)}
                        key={item.value}
                      >
                        {item.icon && (
                          <IconPack
                            Comp={item.icon}
                            color={VideoDesktopColor.IconColor}
                          />
                        )}

                        <span style={{ marginLeft: 12 }}>{item.label}</span>
                      </PopoverCardWrapper>
                    );
                  })}
                </PopoverWrapper>
              }
            >
              {sortPattern && !!sortPattern.icon && sortPattern.title && (
                <IconWrapper>
                  <IconPack
                    Comp={sortPattern.icon}
                    color={VideoDesktopColor.IconColor}
                    title={sortPattern.title}
                  />
                </IconWrapper>
              )}
            </Popover>
          </li>
        </ControlInfo>
        {control && <VideoList control={control} />}
      </FooterWrapper>
    </Wrapper>
  );
};

const PopoverCardWrapper = styled.div`
  width: 100%;
  height: 50px;
  color: ${VideoDesktopColor.TitleColor};
  display: flex;
  align-items: center;
  padding: 0 24px;
  border-radius: 8px;
  transition: all 0.5s;
  cursor: pointer;
  &:hover {
    background-color: rgba(0, 0, 0, 0.1);
  }
`;

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  width: 150px;
`;

const IconWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

const ControlInfo = styled.div`
  height: 50px;
  display: flex;
  flex: 1;
  align-items: center;
  li {
    cursor: pointer;
  }
  li::marker {
    content: '';
  }
  img {
    opacity: 0.8;

    &:hover {
      opacity: 1;
    }
  }
`;

const FooterInfo = styled.ul`
  color: ${VideoDesktopColor.TitleColor};
  font-size: 12px;
  .li-footportrait {
    width: 40px;
    height: 40px;
    border-radius: 100px;
    background-color: blueviolet;
    display: flex;
    align-items: center;
    justify-content: center;
    img {
      width: 100%;
      height: 100%;
    }
  }

  .title {
    width: 193px;
    margin-bottom: 3px;
    font-size: 12px;
  }

  .ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const Wrapper = styled.div`
  position: absolute;
  width: 100%;
  left: 0;
  right: 0;
  bottom: 0px;
  transition: all 0.5s;
`;

const FooterWrapper = styled.div`
  border-top: 1px solid ${VideoDesktopColor.ActionBorder};
  width: 100%;
  height: 0px;
  position: absolute;
  bottom: 0px;
  display: -webkit-flex;
  justify-content: start;
  background: rgba(21, 28, 48, 0.9) url(img/icon/videoDesktop/hotText_Line.png)
    no-repeat;
  background-size: 100% auto;
  transition: all linear 0.2s;
  z-index: 5;
  transition: all 0.5s;
  opacity: 0;
  &.show {
    height: 50px;
    opacity: 1;
  }

  > ul {
    height: 50px;
    display: flex;
    align-items: center;
  }
`;

const FootKnockWrapper = styled.div`
  width: 61px;
  min-height: 19px;
  position: absolute;
  right: 33px;
  top: -19px;
  cursor: pointer;
  transition: all 0.5s;
  z-index: 5;
`;

const LockWrapper = styled.div`
  width: 100%;
  height: 19px;
  position: absolute;
  right: 0;
  top: -19px;
  z-index: 3;
  .before_footer_control {
    width: 100%;
    height: 20px;
    position: fixed;
    z-index: 4;
    bottom: 0;
  }
  .foot_knock_on {
    background: url(img/icon/videoDesktop/knock_all.png) no-repeat;
    background-position: 0 0;
    z-index: 2;
    opacity: 1;
    width: 100%;
    height: 100%;
    position: absolute;
    top: 0;
    left: 0;
  }

  .foot_knock_off {
    background: url(img/icon/videoDesktop/knock_all.png) no-repeat;
    background-position: -128px 0;
    z-index: 2;
    opacity: 1;
    width: 100%;
    height: 100%;
    position: absolute;
    top: 0;
    left: 0;
  }
`;
