import React, { useState, useEffect } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSelector, useDispatch } from 'react-redux';
import { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import './general.scss';
import { LazyLoadImage } from 'react-lazy-load-image-component';

import * as FaIcons from '@fortawesome/free-solid-svg-icons';
import * as FaRegIcons from '@fortawesome/free-regular-svg-icons';
import * as AllIcons from './icons';
import { AllReducers } from '../../reducers';
import { Dim } from '../../reducers/globals';

/** Icon组件的属性接口 */
interface IconProps {
  /** 图标源名称 */
  src?: string;
  /** 是否为UI图标 */
  ui?: boolean;
  /** 是否为外部链接 */
  ext?: boolean;
  /** 是否可点击派发action */
  pr?: boolean;
  /** 点击派发的action类型 */
  click?: string;
  /** 自定义action类型 */
  customAction?: string;
  /** action载荷，支持字符串和数字 */
  payload?: string | number;
  /** 菜单标识 */
  menu?: string;
  /** FontAwesome图标名称 */
  fafa?: string;
  /** 是否使用regular图标 */
  reg?: boolean;
  /** 自定义SVG图标名称 */
  icon?: string;
  /** 自定义类名 */
  className?: string;
  /** 宽度 */
  width?: string | number;
  /** 高度 */
  height?: string | number;
  /** 颜色 */
  color?: string;
  /** 外边距 */
  margin?: string;
  /** 是否翻转 */
  flip?: boolean;
  /** 是否反色，支持布尔和null */
  invert?: boolean | null;
  /** 是否圆角 */
  rounded?: boolean;
  /** 激活状态，支持字符串和布尔 */
  active?: string | boolean;
  /** 打开标识，支持字符串和布尔 */
  open?: string | boolean;
  /** 点击事件回调 */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  /** 图片加载错误回调 */
  onError?: React.ReactEventHandler<HTMLImageElement>;
  /** 标题属性 */
  title?: string;
  /** 是否打开本地图片 */
  openLocalImg?: boolean;
}

/** Image组件的属性接口 */
interface ImageProps {
  /** 图片目录 */
  dir?: string;
  /** 图片源名称 */
  src: string;
  /** 是否为外部链接 */
  ext?: boolean;
  /** 错误回退图片 */
  err?: string;
  /** 是否作为背景图 */
  back?: boolean;
  /** 自定义类名 */
  className?: string;
  /** 元素id */
  id?: string;
  /** 是否懒加载 */
  lazy?: boolean;
  /** 宽度 */
  w?: string | number;
  /** 高度 */
  h?: string | number;
  /** 是否自由尺寸 */
  free?: boolean;
  /** 变量标识 */
  var?: string;
  /** 点击事件回调 */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  /** 点击派发的action类型 */
  click?: string;
  /** 自定义action类型 */
  customAction?: string;
  /** action载荷 */
  payload?: string;
}

/** SnapScreen组件的属性接口 */
interface SnapScreenProps {
  /** 是否显示快照屏幕 */
  snap: boolean;
  /** 是否反色，支持布尔和null */
  invert?: boolean | null;
  /** 应用标识 */
  app?: string;
  /** 自定义action类型 */
  customAction?: string;
  /** 关闭快照回调 */
  closeSnap: () => void;
}

/** ToolBar组件的属性接口 */
interface ToolBarProps {
  /** 应用标识 */
  app?: string;
  /** 工具栏图标 */
  icon?: string;
  /** 应用名称 */
  name?: string;
  /** 窗口尺寸状态 */
  size?: string;
  /** 是否浮动 */
  float?: boolean;
  /** 是否禁用反色 */
  noinvert?: boolean;
  /** 是否反色，支持布尔和null */
  invert?: boolean | null;
  /** 背景色 */
  bg?: string;
}

/** LazyComponent组件的属性接口 */
interface LazyComponentProps {
  /** 是否显示 */
  show: boolean;
  /** 子元素 */
  children: React.ReactNode;
}

/** Icon组件 - 渲染各类图标（图片/FontAwesome/SVG） */
export const Icon = (props: IconProps): React.ReactElement => {
  /** Redux dispatch */
  const dispatch = useDispatch();

  /** 计算图标源路径 */
  let src: string | undefined = !props.src
    ? undefined
    : `img/icon/${props.ui != null ? 'ui/' : ''}${props.src}.png`;

  /** 处理外部链接和本地图片的源路径 */
  if (
    props.ext != null ||
    (props.src && props.src.includes('http')) ||
    props.openLocalImg
  ) {
    src = props.src;
  }

  /** 可点击样式标识 */
  let prtclk = '';
  if (props.src) {
    if (props.onClick != null || props.pr != null) {
      prtclk = 'prtclk';
    }
  }

  /** 点击事件派发处理 */
  const clickDispatch = (event: React.MouseEvent<HTMLElement>): void => {
    if (props.customAction) {
      return;
    }
    /** 构造action对象 */
    const action = {
      type: event.currentTarget.dataset.action ?? '',
      payload: event.currentTarget.dataset.payload,
    };
    if (action.type) {
      dispatch(action);
    }
  };

  /** FontAwesome图标渲染分支 */
  if (props.fafa != null) {
    // info 先解析图标定义：solid/regular 互为回退，缺名时不再把 undefined 交给 FA（消除 "Could not find icon" 噪声并暴露坏名）
    const faDefined =
      (props.reg == null
        ? (FaIcons[props.fafa as keyof typeof FaIcons] ??
          FaRegIcons[props.fafa as keyof typeof FaRegIcons])
        : (FaRegIcons[props.fafa as keyof typeof FaRegIcons] ??
          FaIcons[props.fafa as keyof typeof FaIcons])) as IconDefinition | undefined;
    if (!faDefined && import.meta.env.DEV) {
      console.warn(`[Icon] FontAwesome 图标未找到: ${props.fafa}`);
    }
    return (
      <div
        className={`uicon prtclk ${props.className || ''}`}
        onClick={props.onClick || (props.click ? clickDispatch : undefined)}
        data-action={props.click || props.customAction}
        data-payload={props.payload}
        data-menu={props.menu}
      >
        {faDefined ? (
          <FontAwesomeIcon
            data-flip={props.flip != null}
            data-invert={props.invert != null ? 'true' : 'false'}
            data-rounded={props.rounded != null ? 'true' : 'false'}
            style={{
              width: props.width,
              height: props.height || props.width,
              color: props.color || undefined,
              margin: props.margin || undefined,
            }}
            icon={faDefined}
          />
        ) : null}
      </div>
    );
  } else if (props.icon != null) {
    /** 自定义SVG图标组件 */
    const CustomIcon = AllIcons[props.icon as keyof typeof AllIcons] as (
      props: React.SVGProps<SVGSVGElement>,
    ) => React.ReactElement;
    return (
      <div
        className={`uicon prtclk ${props.className || ''}`}
        onClick={props.onClick || (props.click ? clickDispatch : undefined)}
        data-action={props.click || props.customAction}
        data-payload={props.payload}
        data-menu={props.menu}
      >
        <CustomIcon
          data-flip={props.flip != null}
          data-invert={props.invert != null ? 'true' : 'false'}
          data-rounded={props.rounded != null ? 'true' : 'false'}
          style={{
            width: props.width,
            height: props.height || props.width,
            fill: props.color || undefined,
            margin: props.margin || undefined,
          }}
        />
      </div>
    );
  } else {
    /** 默认图片图标渲染分支 */
    return (
      <div
        className={`uicon ${props.className || ''} ${prtclk}`}
        data-open={props.open}
        data-action={props.click || props.customAction}
        data-active={props.active}
        data-payload={props.payload}
        onClick={props.onClick || (props.pr ? clickDispatch : undefined)}
        data-menu={props.menu}
        data-pr={props.pr}
      >
        {props.className === 'tsIcon' ? (
          <div
            onClick={props.click != null ? clickDispatch : undefined}
            style={{ width: props.width, height: props.width }}
            data-action={props.click || props.customAction}
            data-payload={props.payload}
            data-click={props.click != null}
            data-flip={props.flip != null}
            data-invert={props.invert != null ? 'true' : 'false'}
            data-rounded={props.rounded != null ? 'true' : 'false'}
          >
            <img
              width={props.width}
              height={props.height}
              data-action={props.click || props.customAction}
              data-payload={props.payload}
              data-click={props.click != null}
              data-flip={props.flip != null}
              data-invert={props.invert != null ? 'true' : 'false'}
              data-rounded={props.rounded != null ? 'true' : 'false'}
              onError={props.onError}
              src={src}
              style={{
                margin: props.margin || undefined,
              }}
              alt=""
            />
          </div>
        ) : (
          <img
            width={props.width}
            height={props.height}
            onClick={
              props.click != null
                ? (clickDispatch as React.MouseEventHandler<HTMLImageElement>)
                : undefined
            }
            data-action={props.click || props.customAction}
            data-payload={props.payload}
            data-click={props.click != null}
            data-flip={props.flip != null}
            data-invert={props.invert != null ? 'true' : 'false'}
            data-rounded={props.rounded != null ? 'true' : 'false'}
            src={src}
            onError={props.onError}
            style={{
              margin: props.margin || undefined,
            }}
            alt=""
          />
        )}
      </div>
    );
  }
};

/** Image组件 - 渲染图片，支持懒加载和背景图模式 */
export const Image = (props: ImageProps): React.ReactElement => {
  /** Redux dispatch */
  const dispatch = useDispatch();

  /** 计算图片源路径 */
  let src = `img/${(props.dir ? props.dir + '/' : '') + props.src}.png`;
  /** 处理外部链接的源路径 */
  if (props.ext != null) {
    src = props.src;
  }

  /** 图片加载错误处理 */
  const errorHandler = (e: React.SyntheticEvent<HTMLImageElement>): void => {
    if (props.err) {
      e.currentTarget.src = props.err;
    }
  };

  /** 点击事件派发处理 */
  const clickDispatch = (event: React.MouseEvent<HTMLElement>): void => {
    /** 构造action对象 */
    const action = {
      type: event.currentTarget.dataset.action ?? '',
      payload: event.currentTarget.dataset.payload,
    };
    if (action.type) {
      dispatch(action);
    }
  };

  return (
    <div
      className={`imageCont prtclk ${props.className || ''}`}
      id={props.id}
      style={{
        backgroundImage: props.back ? `url(${src})` : undefined,
      }}
      data-back={props.back != null}
      onClick={props.onClick || (props.click ? clickDispatch : undefined)}
      data-action={props.click || props.customAction}
      data-payload={props.payload}
      data-var={props.var}
    >
      {!props.back ? (
        props.lazy ? (
          <LazyLoadImage
            width={props.w}
            height={props.h}
            data-free={props.free != null}
            data-var={props.var}
            loading={props.lazy ? 'lazy' : undefined}
            src={src}
            alt=""
            onError={errorHandler}
          />
        ) : (
          <img
            width={props.w}
            height={props.h}
            data-free={props.free != null}
            data-var={props.var}
            loading={props.lazy ? 'lazy' : undefined}
            src={src}
            alt=""
            onError={errorHandler}
          />
        )
      ) : null}
    </div>
  );
};

/** SnapScreen组件 - 窗口快照布局选择器 */
export const SnapScreen = (
  props: SnapScreenProps,
): React.ReactElement | null => {
  /** Redux dispatch */
  const dispatch = useDispatch();
  /** 延迟关闭状态 */
  const [delay, setDelay] = useState(false);
  /** 从Redux获取布局数据 */
  const lays = useSelector((state: AllReducers) => state.globals.lays);

  /** 点击事件派发处理 */
  const clickDispatch = (event: React.MouseEvent<HTMLDivElement>): void => {
    /** 构造action对象，包含布局维度信息 */
    const action = {
      type: event.currentTarget.dataset.action ?? '',
      payload: event.currentTarget.dataset.payload,
      dim: JSON.parse(event.currentTarget.dataset.dim ?? '{}') as Dim,
    };
    if (action.dim && action.type) {
      dispatch(action);
      props.closeSnap();
    }
  };

  /** 延迟关闭效果，实现快照屏幕淡出动画 */
  useEffect(() => {
    if (delay && props.snap) {
      setTimeout(() => {
        setDelay(false);
      }, 500);
    } else if (props.snap) {
      setDelay(true);
    }
  }, [delay, props.snap]);

  /** 渲染快照布局网格 */
  return props.snap || delay ? (
    <div className="snapcont mdShad" data-dark={props.invert != null}>
      {lays.map((x, i) => {
        return (
          <div key={i} className="snapLay">
            {x.map((y, j) => (
              <div
                key={j}
                className="snapper"
                style={{
                  borderTopLeftRadius: (y.br % 2 === 0 ? 1 : 0) * 4,
                  borderTopRightRadius: (y.br % 3 === 0 ? 1 : 0) * 4,
                  borderBottomRightRadius: (y.br % 5 === 0 ? 1 : 0) * 4,
                  borderBottomLeftRadius: (y.br % 7 === 0 ? 1 : 0) * 4,
                }}
                onClick={clickDispatch}
                data-dim={JSON.stringify(y.dim)}
                data-action={props.app || props.customAction}
                data-payload="resize"
              />
            ))}
          </div>
        );
      })}
    </div>
  ) : null;
};

/** ToolBar组件 - 窗口工具栏，支持拖拽移动和调整大小 */
export const ToolBar = (props: ToolBarProps): React.ReactElement => {
  /** Redux dispatch */
  const dispatch = useDispatch();
  /** 快照屏幕显示状态 */
  const [snap, setSnap] = useState(false);

  /** 打开快照屏幕 */
  const openSnap = (): void => {
    setSnap(true);
  };

  /** 关闭快照屏幕 */
  const closeSnap = (): void => {
    setSnap(false);
  };

  /** 工具栏点击，将窗口置顶 */
  const toolClick = (): void => {
    if (!props.app) return;
    dispatch({
      type: props.app,
      payload: 'front',
    });
  };

  /** 拖拽初始位置 */
  let posP: [number, number] = [0, 0];
  /** 拖拽初始尺寸 */
  let dimP: [number, number] = [0, 0];
  /** 鼠标按下位置 */
  let posM: [number, number] = [0, 0];
  /** 当前拖拽的目标窗口元素 */
  let wnapp: HTMLElement | null = null;
  /** 拖拽操作类型：0=移动，1=调整大小 */
  let op = 0;
  /** 调整大小的方向向量 */
  let vec: [number, number] = [0, 0];

  /** 拖拽开始处理 */
  const toolDrag = (e: React.MouseEvent<HTMLDivElement>): void => {
    e.preventDefault();
    posM = [e.clientY, e.clientX];
    op = Number(e.currentTarget.dataset.op ?? '0');

    if (op === 0) {
      wnapp = e.currentTarget.parentElement?.parentElement ?? null;
    } else {
      const vecStr = e.currentTarget.dataset.vec ?? '0,0';
      vec = vecStr.split(',').map(Number) as [number, number];
      wnapp =
        e.currentTarget.parentElement?.parentElement?.parentElement ?? null;
    }

    if (wnapp) {
      wnapp.classList.add('notrans');
      wnapp.classList.add('z9900');
      posP = [wnapp.offsetTop, wnapp.offsetLeft];
      dimP = [
        parseFloat(getComputedStyle(wnapp).height.replace('px', '')),
        parseFloat(getComputedStyle(wnapp).width.replace('px', '')),
      ];
    }

    document.onmouseup = closeDrag;
    document.onmousemove = eleDrag;
  };

  /** 设置窗口位置 */
  const setPos = (pos0: number, pos1: number): void => {
    if (wnapp) {
      wnapp.style.top = pos0 + 'px';
      wnapp.style.left = pos1 + 'px';
    }
  };

  /** 设置窗口尺寸 */
  const setDim = (dim0: number, dim1: number): void => {
    if (wnapp) {
      wnapp.style.height = dim0 + 'px';
      wnapp.style.width = dim1 + 'px';
    }
  };

  /** 拖拽移动中处理 */
  const eleDrag = (e: MouseEvent): void => {
    e.preventDefault();
    if (!wnapp) return;

    /** 计算新位置 */
    const pos0 = posP[0] + e.clientY - posM[0];
    /** 计算新位置 */
    const pos1 = posP[1] + e.clientX - posM[1];
    /** 计算新高度 */
    const dim0 = dimP[0] + vec[0] * (e.clientY - posM[0]);
    /** 计算新宽度 */
    const dim1 = dimP[1] + vec[1] * (e.clientX - posM[1]);

    if (op === 0) {
      setPos(pos0, pos1);
    } else {
      /** 最小尺寸限制 */
      const clampedDim0 = Math.max(dim0, 320);
      /** 最小尺寸限制 */
      const clampedDim1 = Math.max(dim1, 320);
      /** 调整后位置 */
      const adjustedPos0 =
        posP[0] + Math.min(vec[0], 0) * (clampedDim0 - dimP[0]);
      /** 调整后位置 */
      const adjustedPos1 =
        posP[1] + Math.min(vec[1], 0) * (clampedDim1 - dimP[1]);
      setPos(adjustedPos0, adjustedPos1);
      setDim(clampedDim0, clampedDim1);
    }
  };

  /** 拖拽结束处理 */
  const closeDrag = (): void => {
    document.onmouseup = null;
    document.onmousemove = null;

    if (!wnapp) return;

    wnapp.classList.remove('notrans');
    wnapp.classList.remove('z9900');

    /** 构造resize action，记录最终窗口位置和尺寸 */
    const action = {
      type: props.app as string,
      payload: 'resize',
      dim: {
        width: getComputedStyle(wnapp).width,
        height: getComputedStyle(wnapp).height,
        top: getComputedStyle(wnapp).top,
        left: getComputedStyle(wnapp).left,
      },
    };

    dispatch(action);
  };

  return (
    <>
      <div
        className="toolbar"
        data-float={props.float != null}
        data-noinvert={props.noinvert != null}
        style={{
          background: props.bg,
        }}
      >
        <div
          className="topInfo flex flex-grow items-center"
          data-float={props.float != null}
          onClick={toolClick}
          onMouseDown={toolDrag}
          data-op="0"
        >
          <Icon src={props.icon} width={14} />
          <div
            className="appFullName text-xss"
            data-white={props.invert != null}
          >
            {props.name}
          </div>
        </div>
        <div className="actbtns flex items-center">
          <Icon
            invert={props.invert}
            click={props.app}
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
              invert={props.invert}
              click={props.app}
              ui
              pr
              width={12}
              payload="mxmz"
              src={props.size === 'full' ? 'maximize' : 'maxmin'}
            />
            <SnapScreen
              invert={props.invert}
              app={props.app}
              snap={snap}
              closeSnap={closeSnap}
            />
          </div>
          <Icon
            className="closeBtn"
            invert={props.invert}
            click={props.app}
            payload="close"
            pr
            src="close"
            ui
            width={14}
          />
        </div>
      </div>
      <div className="resizecont topone">
        <div className="flex">
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,-1"
          />
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,0"
          />
        </div>
      </div>
      <div className="resizecont leftone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="0,-1"
          />
        </div>
      </div>
      <div className="resizecont rightone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="0,1"
          />
        </div>
      </div>
      <div className="resizecont bottomone">
        <div className="flex">
          <div
            className="conrsz cursor-ne-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,-1"
          />
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,0"
          />
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,1"
          />
        </div>
      </div>
    </>
  );
};

/** LazyComponent组件 - 延迟加载组件，首次显示后保持挂载 */
export const LazyComponent = ({
  show,
  children,
}: LazyComponentProps): React.ReactElement | null => {
  /** 是否已加载 */
  const [loaded, setLoad] = useState(false);

  /** 首次显示时标记为已加载 */
  useEffect(() => {
    if (show && !loaded) setLoad(true);
  }, [show, loaded]);

  return show || loaded ? <>{children}</> : null;
};
