import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { ImageVideoColor } from '../styles/imageVideoColor';
import { FontSize } from '../../../styles/FontSize';
import { IconPack } from '../../../components/Icon';
import {
  Down,
  ExpandTextInput,
  Info,
  Like,
  MemoryCardOne,
  MovieBoard,
  MultiRectangle,
  ReduceTwo,
  ZoomIn,
  ZoomOut,
} from '@icon-park/react';
import { Divider, Popover, Slider, SliderSingleProps, Tooltip } from 'antd';
import { ZoomSelectOptions } from '../consts/zoomSelectKeys';
import { openFullScreen } from '../../../utils/fullScreen';
import { useImageZoomConfigContext } from '../providers/useImageZoomConfig';
import { useImageVideoTabConfigContext } from '../providers/useImageVideoTabConfig';

const formatter: NonNullable<SliderSingleProps['tooltip']>['formatter'] = (
  value
) => `${value}%`;

export const ImageAndVideoAction = () => {
  const { nowFile } = useImageVideoTabConfigContext();

  const [editZoom, setEditZoom] = useState(false);

  const { zoomRatio, onUpdateZoomRatio } = useImageZoomConfigContext();

  const handleZoomBlur = useCallback(
    (e: React.FocusEvent<HTMLInputElement, Element>) => {
      const {
        target: { value },
      } = e;

      // 判断是否为数字
      if (isNaN(+value)) {
        setEditZoom(false);
        return;
      }

      // 判断数字范围
      if (+value < 0 || +value > 800) {
        setEditZoom(false);
        return;
      }

      onUpdateZoomRatio(Math.ceil(+value));
      setEditZoom(false);
    },
    [onUpdateZoomRatio]
  );

  const handleFullScreen = useCallback(async () => {
    openFullScreen('image-and-content-wrapper');
  }, []);

  const popoverContent = (
    <PopoverBodyWrapper>
      {ZoomSelectOptions.map((item) => {
        return (
          <SelectWrapper
            onClick={() => onUpdateZoomRatio(+item.value)}
            key={item.value}
          >
            {item.label}
          </SelectWrapper>
        );
      })}
    </PopoverBodyWrapper>
  );
  return (
    <Wrapper>
      <Tooltip title="显示当前目录(F)">
        <IconWrapper>
          <IconPack Comp={MovieBoard} />
        </IconWrapper>
      </Tooltip>
      <Divider
        type="vertical"
        style={{
          background: ImageVideoColor.ActionBorderColor,
          height: 25,
          marginInline: 1,
        }}
      />
      <Tooltip title="添加到收藏夹(L)">
        <IconWrapper>
          <IconPack Comp={Like} />
        </IconWrapper>
      </Tooltip>
      <Tooltip title="文件信息(Alt+Enter)">
        <IconWrapper>
          <IconPack Comp={Info} />
        </IconWrapper>
      </Tooltip>
      <Divider
        type="vertical"
        style={{
          background: ImageVideoColor.ActionBorderColor,
          height: 20,
          marginInline: 1,
        }}
      />
      <InfoWrapper>
        <span className="icon_wrapper turn">
          <IconPack Comp={MultiRectangle} />
        </span>
        {nowFile && (
          <>
            <span>
              {nowFile
                ? `${nowFile?.info?.width}x${nowFile?.info?.height}`
                : '-'}
            </span>
            <span className="icon_wrapper">
              <IconPack Comp={MemoryCardOne} />
            </span>
            <span>{nowFile?.stat?.size || '-'}</span>
          </>
        )}
      </InfoWrapper>
      <Tooltip title="缩放到实际大小(Ctrl+1)">
        <IconWrapper>
          <IconPack Comp={ReduceTwo} />
        </IconWrapper>
      </Tooltip>
      <ZoomSelectWrapper>
        <span className="zoom-span">
          {editZoom ? (
            <Input
              type="number"
              defaultValue={zoomRatio}
              onBlur={handleZoomBlur}
            />
          ) : (
            <span onClick={() => setEditZoom(true)}>{`${zoomRatio}%`}</span>
          )}
        </span>
        <Popover
          content={popoverContent}
          color={ImageVideoColor.SelectWrapperBackground}
        >
          <span className="select-icon">
            <IconPack Comp={Down} />
          </span>
        </Popover>
      </ZoomSelectWrapper>
      <Tooltip title="缩小(Ctrl-)">
        <IconWrapper
          className={zoomRatio <= 0 ? 'no_action' : ''}
          onClick={() => {
            if (zoomRatio <= 25) {
              onUpdateZoomRatio(0);
              return;
            }
            onUpdateZoomRatio(zoomRatio - 25);
          }}
        >
          <IconPack Comp={ZoomOut} />
        </IconWrapper>
      </Tooltip>
      <SliderWrapper>
        <Slider
          value={zoomRatio}
          max={800}
          onChange={(value) => onUpdateZoomRatio(value)}
          tooltip={{ formatter }}
          style={{
            width: '80%',
          }}
          styles={{
            rail: {
              backgroundColor: ImageVideoColor.SliderBackgroundColor,
            },
            track: {
              backgroundColor: ImageVideoColor.SliderColor,
            },
            handle: {
              color: ImageVideoColor.SliderColor,
            },
          }}
        />
      </SliderWrapper>
      <Tooltip title="放大(Ctrl+)">
        <IconWrapper
          onClick={() => {
            if (zoomRatio <= 775) {
              onUpdateZoomRatio(zoomRatio + 25);
              return;
            }
            onUpdateZoomRatio(800);
          }}
          className={zoomRatio >= 800 ? 'no_action' : ''}
        >
          <IconPack Comp={ZoomIn} />
        </IconWrapper>
      </Tooltip>
      <Divider
        type="vertical"
        style={{
          background: ImageVideoColor.ActionBorderColor,
          height: 25,
          marginInline: 1,
        }}
      />
      <Tooltip title="全屏(F11)">
        <IconWrapper onClick={handleFullScreen}>
          <IconPack Comp={ExpandTextInput} />
        </IconWrapper>
      </Tooltip>
    </Wrapper>
  );
};

const InfoWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  color: ${ImageVideoColor.InfoColor};

  .icon_wrapper {
    margin: 0 14px;
  }

  .turn {
    transform: rotateY(-180deg);
  }
`;

const Wrapper = styled.div`
  height: 40px;
  width: 100%;
  background: ${ImageVideoColor.ActionBackground};
  color: ${ImageVideoColor.White};
  font-size: ${FontSize.Small};
  display: flex;
  align-items: center;
`;

const IconWrapper = styled.div`
  padding: 8px 12px;
  border-radius: 4px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  background-color: ${ImageVideoColor.ActionBackground};

  &:hover {
    background-color: ${ImageVideoColor.HoverColor};
  }

  &.no_action {
    cursor: no-drop;
    color: ${ImageVideoColor.DisabledColor};
    background-color: ${ImageVideoColor.ActionBackground};
  }
`;

const SliderWrapper = styled.div`
  width: 130px;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const ZoomSelectWrapper = styled.div`
  border: 1px solid ${ImageVideoColor.SelectWrapperBorder};
  background: ${ImageVideoColor.SelectWrapperBackground};
  border-radius: 4px;
  width: 77px;
  height: 32px;
  font-size: ${FontSize.Small};
  color: ${ImageVideoColor.White};
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-left: 12px;
  padding-right: 2px;

  .zoom-span {
    flex: 1;
    display: inline-block;
  }
  .select-icon {
    border-radius: 4px;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    width: 25px;
    height: 25px;
    &:hover {
      background-color: ${ImageVideoColor.HoverColor};
    }
  }

  &.no_action {
    cursor: no-drop;
    color: ${ImageVideoColor.DisabledColor};
    background-color: ${ImageVideoColor.ActionBackground};
  }
`;

const Input = styled.input`
  width: 100%;
  color: ${ImageVideoColor.White};
  background: ${ImageVideoColor.SelectWrapperBackground};
  transition: all 0.5s;

  &:hover {
    background: rgb(255 255 255 / 33%);
    transition: all 0.5s;
  }
  &:focus {
    border-bottom: 2px solid var(--clrPrm);
    transition: all 0.5s;
  }
  &:focus-visible {
    outline: none;
  }
  &::-webkit-inner-spin-button,
  &::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
`;

const PopoverBodyWrapper = styled.div`
  width: 80px;
  padding: 2.5;
`;

const SelectWrapper = styled.div`
  width: 100%;
  height: 35px;
  display: flex;
  align-items: center;
  padding-left: 20px;
  border-radius: 5px;
  transition: all 0.5s;
  color: ${ImageVideoColor.White};
  cursor: pointer;
  &:hover {
    background-color: ${ImageVideoColor.HoverColor};
  }
`;
