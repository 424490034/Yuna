import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Slider } from 'antd';
import { Color } from '../../../styles/Color';
import { useSelector, useDispatch } from 'react-redux';
import { Icon } from '../../General';
import Battery from '../../Shared/Battery';
import * as Actions from '../../../utils';
import { getTreeValue } from '../../../utils';
import { AllReducers } from '../../../reducers';
import { useMuteVolume, useUpdateVolume } from '../../../apis/loudness';
import { useGlobalConfigContext } from '../../../providers/globalConfig';
import { QuicksApp } from '../QuicksApp';
import { MediaManage } from '../MediaManage';

export type SidePaneDispatchProps = {
  action: string;
  payload: string;
};

const SideWrapper = styled.div`
  --prefix: PANE;
`;

const StyledSlider = styled(Slider)`
  &.ant-slider {
    flex: 1;
    .ant-slider-rail {
      height: 4px;
      background: ${Color.BorderPrimary};
      border-radius: 10px;
    }
    .ant-slider-track {
      height: 4px;
      background: var(--clrPrm);
      border-radius: 10px;
    }
    .ant-slider-handle {
      width: 18px;
      height: 18px;
      border-radius: 10px;
      border: 4px solid var(--sliderThumbClr);
      background-color: var(--clrPrm);
      box-shadow: none;
      margin-top: -4px;
    }
    .ant-slider-handle:hover {
      border-width: 3px;
    }
    .ant-slider-handle:active {
      border-width: 5px;
    }
  }
`;

export const SidePane: React.FC = () => {
  const [volume, setInputVolume] = useState<number | undefined>(0);
  const [brightness, setBrightness] = useState<number>(100);
  const [pnstates, setPnstate] = useState<boolean[]>([]);

  const sidepane = useSelector((state: AllReducers) => state.sidepane);
  const setting = useSelector((state: AllReducers) => state.setting);
  const tasks = useSelector((state: AllReducers) => state.taskbar);
  const dispatch = useDispatch();

  const {
    volume: systemVolume,
    refreshVolume,
    isMute,
  } = useGlobalConfigContext();
  const [, updateVolume] = useUpdateVolume();
  const [, muteVolume] = useMuteVolume();

  // 使用 antd Slider，不再需要手动设置 range 背景渐变

  const handleVolumeChangeUI = useCallback((vol: number) => {
    setInputVolume(vol);
  }, []);

  const handleVolumeCommit = useCallback(
    (vol: number) => {
      let aud = 3;
      if (vol < 70) aud = 2;
      if (vol < 30) aud = 1;
      if (vol === 0) aud = 0;

      setInputVolume(vol);
      updateVolume({
        data: {
          volume: vol,
        },
      });
      dispatch({ type: 'TASKAUDO', payload: aud });
    },
    [dispatch, updateVolume],
  );

  const handleBrightnessChangeUI = useCallback((value: number) => {
    const brgt = Number(value);
    const overlay = document.getElementById(
      'brightoverlay',
    ) as HTMLElement | null;
    if (overlay) {
      overlay.style.opacity = String((100 - brgt) / 100);
    }
    setBrightness(brgt);
  }, []);

  const handleBrightnessCommit = useCallback(
    (value: number) => {
      const brgt = Number(value);
      dispatch({
        type: 'STNGSETV',
        payload: {
          path: 'system.display.brightness',
          value: brgt,
        },
      });
    },
    [dispatch],
  );

  useEffect(() => {
    if (systemVolume !== volume) {
      setInputVolume(systemVolume);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemVolume]);

  // 同步亮度值到受控滑块
  const settingBrightness = useMemo(() => {
    const val = getTreeValue(setting, 'system.display.brightness');
    return typeof val === 'number' ? val : 100;
  }, [setting]);

  useEffect(() => {
    setBrightness(settingBrightness);
  }, [settingBrightness]);

  useEffect(() => {
    const tmp: boolean[] = [];
    for (let i = 0; i < sidepane.quicks.length; i++) {
      const raw = getTreeValue(setting, sidepane.quicks[i].state) as unknown;
      const val =
        sidepane.quicks[i].name === '主题' ? raw === 'dark' : Boolean(raw);
      tmp.push(val);
    }
    setPnstate(tmp);
  }, [setting, sidepane]);

  useEffect(() => {
    sidepane.quicks.forEach((item, i) => {
      if (item.src === 'nightlight') {
        document.body.dataset.sepia = String(!!pnstates[i]);
      }
    });
  }, [sidepane.quicks, pnstates]);

  const handleMuteVolume = useCallback(async () => {
    await muteVolume({ data: { isMute: !isMute } });
    refreshVolume(true);
  }, [isMute, muteVolume, refreshVolume]);

  const handleClickDispatch = useCallback(
    ({ action, payload }: SidePaneDispatchProps) => {
      const actionObj = { type: action, payload };
      if (actionObj.type) {
        if (actionObj.type !== actionObj.type.toUpperCase()) {
          // external runtime action
          // @ts-expect-error dynamic action invocation from Actions map
          Actions[actionObj.type](actionObj.payload);
        } else {
          dispatch(actionObj);
        }
      }
    },
    [dispatch],
  );

  useEffect(() => {
    if (!sidepane.hide) {
      refreshVolume(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidepane.hide]);

  // 鼠标滚轮调整亮度
  const handleBrightnessWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      const step = 2;
      const direction = e.deltaY > 0 ? -step : step;
      const next = Math.min(100, Math.max(10, brightness + direction));
      if (next !== brightness) {
        handleBrightnessChangeUI(next);
        handleBrightnessCommit(next);
      }
    },
    [brightness, handleBrightnessChangeUI, handleBrightnessCommit],
  );

  // 鼠标滚轮调整音量
  const handleVolumeWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      const current = typeof volume === 'number' ? volume : 0;
      const step = 2;
      const direction = e.deltaY > 0 ? -step : step;
      const next = Math.min(100, Math.max(0, current + direction));
      if (next !== current) {
        handleVolumeChangeUI(next);
        handleVolumeCommit(next);
      }
    },
    [volume, handleVolumeChangeUI, handleVolumeCommit],
  );

  return (
    <>
      <MediaManage hide={sidepane.hide} />
      <SideWrapper className="sidePane dpShad" data-hide={sidepane.hide}>
        <div className="quickSettings p-5 pb-8">
          <div className="qkCont">
            {sidepane.quicks.map((qk, idx) => (
              <QuicksApp
                onClickDispatch={handleClickDispatch}
                qk={qk}
                key={idx}
                idx={idx}
                pnstates={pnstates}
              />
            ))}
          </div>
          <div className="sliderCont" onWheel={handleBrightnessWheel}>
            <Icon className="mx-2" src="brightness" ui width={20} />
            <StyledSlider
              className="sliders bSlider"
              min={10}
              max={100}
              value={brightness}
              onChange={handleBrightnessChangeUI}
              onAfterChange={handleBrightnessCommit}
            />
          </div>
          <div className="sliderCont" onWheel={handleVolumeWheel}>
            <Icon
              className="mx-2 cursor-pointer"
              src={'audio' + tasks.audio}
              ui
              width={18}
              onClick={handleMuteVolume}
            />
            <StyledSlider
              className="sliders vSlider"
              min={0}
              max={100}
              value={typeof volume === 'number' ? volume : 0}
              onChange={handleVolumeChangeUI}
              onAfterChange={handleVolumeCommit}
            />
          </div>
        </div>
        <div className="p-1 bottomBar">
          <div className="px-3 battery-sidepane">
            <Battery pct />
          </div>
        </div>
      </SideWrapper>
    </>
  );
};

export default SidePane;
