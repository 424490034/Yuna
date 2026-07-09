import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import styled from 'styled-components';
import { Icon, SnapScreen } from '../../../components/General';
import { ImageVideoColor } from '../styles/imageVideoColor';
import { Button, Divider, Tooltip } from 'antd';
import { FontSize } from '../../../styles/FontSize';
import { IconPack } from '../../../components/Icon';
import { Delete, LeftOne, RightOne, TailoringTwo } from '@icon-park/react';
import { useImageVideoTabConfigContext } from '../providers/useImageVideoTabConfig';

type ImageAndVideoToolBarProps = {
  app?: string;
  icon?: string;
  size?: string;
  name?: string;
  invert?: boolean;
};

export const ImageAndVideoToolBar = ({
  app,
  icon,
  size,
  name,
  invert,
}: ImageAndVideoToolBarProps) => {
  const { onClearList, onLastFile, onNextFile, nowFile } =
    useImageVideoTabConfigContext();
  const dispatch = useDispatch();
  const [snap, setSnap] = useState(false);

  const openSnap = () => {
    setSnap(true);
  };

  const closeSnap = () => {
    setSnap(false);
  };

  const toolClick = () => {
    dispatch({
      type: app,
      payload: 'front',
    });
  };

  let posP = [0, 0],
    dimP = [0, 0],
    posM = [0, 0],
    wnapp: HTMLElement | null = null,
    op: string | number | undefined = 0,
    vec = ['0', '0'];

  const toolDrag = (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
    e = e || window.event;
    e.preventDefault();
    posM = [e.clientY, e.clientX];
    op = e.currentTarget.dataset.op;

    if (op && +op === 0) {
      wnapp =
        e.currentTarget.parentElement &&
        e.currentTarget.parentElement.parentElement;
    } else {
      vec = e.currentTarget.dataset?.vec?.split(',') as string[];
      wnapp =
        e.currentTarget.parentElement &&
        e.currentTarget.parentElement.parentElement &&
        e.currentTarget.parentElement.parentElement.parentElement;
    }

    if (wnapp) {
      wnapp.classList.add('notrans');
      wnapp.classList.add('z9900');
      posP = [wnapp.offsetTop, wnapp.offsetLeft];
      dimP = [
        parseFloat(window.getComputedStyle(wnapp).height.replaceAll('px', '')),
        parseFloat(window.getComputedStyle(wnapp).width.replaceAll('px', '')),
      ];
    }

    document.onmouseup = closeDrag;
    document.onmousemove = eleDrag;
  };

  const setPos = (pos0: number, pos1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.top = pos0 + 'px';
    wnapp.style.left = pos1 + 'px';
  };

  const setDim = (dim0: number, dim1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.height = dim0 + 'px';
    wnapp.style.width = dim1 + 'px';
  };

  const eleDrag = (e: MouseEvent) => {
    e = e || window.event;
    e.preventDefault();

    let pos0 = posP[0] + e.clientY - posM[0],
      pos1 = posP[1] + e.clientX - posM[1],
      dim0 = dimP[0] + +vec[0] * (e.clientY - posM[0]),
      dim1 = dimP[1] + +vec[1] * (e.clientX - posM[1]);

    if (op == 0) setPos(pos0, pos1);
    else {
      dim0 = Math.max(dim0, 320);
      dim1 = Math.max(dim1, 320);
      pos0 = posP[0] + Math.min(+vec[0], 0) * (dim0 - dimP[0]);
      pos1 = posP[1] + Math.min(+vec[1], 0) * (dim1 - dimP[1]);
      setPos(pos0, pos1);
      setDim(dim0, dim1);
    }
  };

  const closeDrag = () => {
    if (!wnapp) {
      return;
    }
    document.onmouseup = null;
    document.onmousemove = null;

    wnapp.classList.remove('notrans');
    wnapp.classList.remove('z9900');

    const action = {
      type: app,
      payload: 'resize',
      dim: {
        width: window.getComputedStyle(wnapp).width,
        height: window.getComputedStyle(wnapp).height,
        top: window.getComputedStyle(wnapp).top,
        left: window.getComputedStyle(wnapp).left,
      },
    };

    dispatch(action);
  };

  return (
    <>
      <TooltipWrapper className="toolbar">
        <TitleWrapper
          className="topInfo flex items-center flex-1"
          onClick={toolClick}
          onMouseDown={toolDrag}
          data-op="0"
        >
          <Icon src={icon} width={14} />
          <div className="appFullName text-xss">{name}</div>
        </TitleWrapper>
        <ActBtnsWrapper className="actbtns flex items-center">
          <ClipButton icon={<IconPack Comp={TailoringTwo} />}>剪裁</ClipButton>
          <Tooltip title="清空列表">
            <ActionIcon Comp={Delete} onClick={onClearList} />
          </Tooltip>
          <StyledDivider type="vertical" />
          <Icon
            invert={invert}
            click={app}
            payload="mnmz"
            pr
            src="minimize"
            ui
            width={12}
          />
          <div
            className="snapbox h-full"
            data-hv={snap}
            onMouseOver={openSnap}
            onMouseLeave={closeSnap}
          >
            <Icon
              invert={invert}
              click={app}
              ui
              pr
              width={12}
              payload="mxmz"
              src={size == 'full' ? 'maximize' : 'maxmin'}
            />
            <SnapScreen
              invert={invert}
              app={app}
              snap={snap}
              closeSnap={closeSnap}
            />
          </div>
          <Icon
            className="closeBtn"
            invert={invert}
            click={app}
            payload="close"
            pr
            src="close"
            ui
            width={14}
          />
        </ActBtnsWrapper>
      </TooltipWrapper>
      <div className="resizecont topone">
        <div className="flex">
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,-1"
          ></div>
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,0"
          ></div>
        </div>
      </div>
      <div className="resizecont leftone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="0,-1"
          ></div>
        </div>
      </div>
      <div className="resizecont rightone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="0,1"
          ></div>
        </div>
      </div>
      <div className="resizecont bottomone">
        <div className="flex">
          <div
            className="conrsz cursor-ne-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,-1"
          ></div>
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,0"
          ></div>
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,1"
          ></div>
        </div>
      </div>
      {nowFile && (
        <>
          <CheckoutButtonWrapper className="left-button" onClick={onLastFile}>
            <IconPack className="left-last" Comp={LeftOne} />
          </CheckoutButtonWrapper>
          <CheckoutButtonWrapper className="right-button" onClick={onNextFile}>
            <IconPack className="right-next" Comp={RightOne} />
          </CheckoutButtonWrapper>
        </>
      )}
    </>
  );
};

const CheckoutButtonWrapper = styled.div`
  width: 20px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: absolute;
  right: 8px;
  top: calc(50% - 24px);
  background: ${ImageVideoColor.Transparent};
  transition: all 0.5s;
  color: ${ImageVideoColor.CheckoutBottomColor};
  cursor: pointer;
  z-index: 5;
  border-radius: 4px;

  &.left-button {
    left: 8px;
  }

  &.right-button {
    right: 8px;
  }

  &:hover {
    background: ${ImageVideoColor.CheckoutBottomBackground};
  }
  .right-next {
    color: ${ImageVideoColor.CheckoutBottomColor};
  }
`;

const TooltipWrapper = styled.div`
  border-radius: 12px 12px 0 0;
  height: 48px;
  padding: 8px 0;
`;

const TitleWrapper = styled.div`
  color: ${ImageVideoColor.White};
  cursor: move;
  padding-right: 24px;

  border-right: 1px solid ${ImageVideoColor.BorderColor};
`;

const ActBtnsWrapper = styled.div`
  color: ${ImageVideoColor.White};
  cursor: pointer;
  margin: -8px 0;
  margin-left: 12px;
`;

const ClipButton = styled(Button)`
  border-radius: 8px;
  height: 32px;
  width: 68px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 6px;
  background: ${ImageVideoColor.ClipButtonBackground};
  color: ${ImageVideoColor.ClipButtonColor};
  font-size: ${FontSize.Small};
  border-width: 0px;
  &:hover {
    background: ${ImageVideoColor.ClipButtonBackground} !important;
    color: ${ImageVideoColor.ClipButtonColor} !important;
  }
`;

const StyledDivider = styled(Divider)`
  border-color: ${ImageVideoColor.BorderColor};
  height: 32px;
`;

const ActionIcon = styled(IconPack)`
  margin: 0 6px;
  color: ${ImageVideoColor.DisabledColor};
  transition: all 0.5s;

  &:hover {
    color: ${ImageVideoColor.White};
    transition: all 0.5s;
  }
`;
