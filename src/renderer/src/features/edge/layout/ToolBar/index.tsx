import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Icon, SnapScreen } from '../../../../components/General';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

/**
 * ToolBar 组件属性
 */
type ToolBarProps = {
  app?: string;
  icon?: string;
  size?: string;
  name?: string;
  invert?: boolean;
};

/**
 * 工具栏容器
 */
const TooltipWrapper = styled.div`
  background-color: ${Color.EdgeChromeBackground};
  border-radius: 12px 12px 0 0;
  height: 38px;
`;

/**
 * 标题容器
 */
const TitleWrapper = styled.div`
  color: ${Color.White};
  cursor: move;
  padding-right: 24px;
`;

/**
 * 操作按钮容器
 */
const ActbtnsWrapper = styled.div`
  color: ${Color.White};
  cursor: pointer;
  margin-left: 24px;
`;

/**
 * 窗口工具栏组件
 * 负责窗口的拖动、缩放、最小化、最大化、关闭等功能
 */
export const ToolBar = ({ app, icon, size, name, invert }: ToolBarProps) => {
  const dispatch = useDispatch();
  const [snap, setSnap] = useState(false);

  /**
   * 打开贴靠菜单
   */
  const openSnap = () => {
    setSnap(true);
  };

  /**
   * 关闭贴靠菜单
   */
  const closeSnap = () => {
    setSnap(false);
  };

  /**
   * 工具栏点击事件
   */
  const toolClick = () => {
    dispatch({
      type: app,
      payload: 'front',
    });
  };

  // 拖动相关变量
  let posP = [0, 0],
    dimP = [0, 0],
    posM = [0, 0],
    wnapp: HTMLElement | null = null,
    op: string | number | undefined = 0,
    vec = ['0', '0'];

  /**
   * 工具栏拖动事件
   */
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

  /**
   * 设置位置
   */
  const setPos = (pos0: number, pos1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.top = pos0 + 'px';
    wnapp.style.left = pos1 + 'px';
  };

  /**
   * 设置尺寸
   */
  const setDim = (dim0: number, dim1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.height = dim0 + 'px';
    wnapp.style.width = dim1 + 'px';
  };

  /**
   * 元素拖动事件
   */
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

  /**
   * 关闭拖动事件
   */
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
        <ActbtnsWrapper className="actbtns flex items-center">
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
        </ActbtnsWrapper>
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
    </>
  );
};
