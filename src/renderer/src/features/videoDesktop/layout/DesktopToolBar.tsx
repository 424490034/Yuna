import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../styles/videoDesktopColor';
import { DesktopMenuKey, DesktopMenuOptions } from '../consts/desktopMenu';
import { useDesktopMenuConfigContext } from '../providers/useMenuConfig';
import { useDispatch } from 'react-redux';
import { useDesktopGlobalQueryConfigContext } from '../providers/useGlobalQueryConfig';
import { AiFloatingButton } from '../../../components/ai/base/AiFloatingButton';

// info 桌面工具栏 Props（新增 AI 面板控制字段）
type DesktopToolBarProps = {
  // info 应用 ID（用于窗口拖拽定位）
  appid: string;
  // info AI 面板是否展开
  aiPanelVisible?: boolean;
  // info 切换 AI 面板展开/收起
  onAiPanelToggle?: () => void;
};

export const DesktopToolBar = ({ appid, aiPanelVisible, onAiPanelToggle }: DesktopToolBarProps) => {
  const dispatch = useDispatch();

  const { globalName, handleUpdateGlobalName } =
    useDesktopGlobalQueryConfigContext();

  const {
    desktopApp,
    desktopMenuKey,
    handleEditDesktopMenu,
    handleMediaLibraryGoBack,
    handleMediaLibraryGoForward,
  } = useDesktopMenuConfigContext();

  const selectLeft = useMemo(() => {
    return {
      [DesktopMenuKey.MediaConfig]: 13,
      [DesktopMenuKey.MediaLibrary]: -81,
    }[
      desktopMenuKey as DesktopMenuKey.MediaConfig | DesktopMenuKey.MediaLibrary
    ];
  }, [desktopMenuKey]);

  const handleMinOrMax = useCallback(() => {
    const action = {
      type: desktopApp.action,
      payload: 'mxmz',
    };
    if (action.type) {
      dispatch(action);
    }
  }, [desktopApp.action, dispatch]);

  const handleMin = useCallback(() => {
    const action = {
      type: desktopApp.action,
      payload: 'mnmz',
    };
    if (action.type) {
      dispatch(action);
    }
  }, [desktopApp.action, dispatch]);

  const handleClose = useCallback(() => {
    const action = {
      type: desktopApp.action,
      payload: 'close',
    };
    if (action.type) {
      dispatch(action);
    }
  }, [desktopApp.action, dispatch]);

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

  const closeDrag = () => {
    if (!wnapp) {
      return;
    }
    document.onmouseup = null;
    document.onmousemove = null;

    wnapp.classList.remove('notrans');
    wnapp.classList.remove('z9900');

    const action = {
      type: desktopApp.action,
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
      wnapp = document.querySelector(`#${appid}`);
    }

    if (wnapp) {
      wnapp.classList.add('notrans');
      wnapp.classList.add('z9900');
      posP = [wnapp.offsetTop, wnapp.offsetLeft];
      dimP = [
        parseFloat(getComputedStyle(wnapp).height.replaceAll('px', '')),
        parseFloat(getComputedStyle(wnapp).width.replaceAll('px', '')),
      ];
    }

    document.onmouseup = closeDrag;
    document.onmousemove = eleDrag;
  };

  const toolClick = useCallback(() => {
    dispatch({
      type: desktopApp.action,
      payload: 'front',
    });
  }, [desktopApp.action, dispatch]);
  return (
    <>
      <Wrapper onClick={toolClick} onMouseDown={toolDrag} data-op="0">
        <BoxWrapper>
          <LineX
            src="img/icon/videoDesktop/trigonometricline.png"
            style={{
              left: selectLeft,
            }}
          />
          <BoxImg src="img/icon/videoDesktop/sliderline.png" />
        </BoxWrapper>
        <LeftUl>
          <li>
            <img src="img/icon/videoDesktop/logo.png" />
          </li>
          <BackLi
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (desktopMenuKey === DesktopMenuKey.MediaLibrary) {
                handleMediaLibraryGoBack();
              }
            }}
          >
            <BackImg src="img/icon/videoDesktop/previouspagehover.png" />
          </BackLi>
          <NextLi
            style={{ marginLeft: 0 }}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (desktopMenuKey === DesktopMenuKey.MediaLibrary) {
                handleMediaLibraryGoForward();
              }
            }}
          >
            <NextImg src="img/icon/videoDesktop/nextpage.png" />
          </NextLi>
          <li>
            <RefreshImg src="img/icon/videoDesktop/refreshhover.png" />
          </li>
          {DesktopMenuOptions.map((item) => {
            return (
              <TitleLi
                key={item.value}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  handleEditDesktopMenu(item.value);
                }}
              >
                <img src={item.icon} />
                {item.label}
              </TitleLi>
            );
          })}
        </LeftUl>
        <RightUl
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
          }}
        >
          <li
            style={{
              marginLeft: 15,
            }}
          >
            <SearchWrapper
              style={{
                minWidth: desktopApp.size == 'full' ? 300 : 200,
              }}
            >
              <input
                value={globalName}
                onChange={({ target: { value } }) => {
                  handleUpdateGlobalName(value);
                }}
                placeholder=""
                id="search_input"
              />
              <div className="wallpaperSearch">
                <img
                  className="init_img"
                  src="img/icon/videoDesktop/wallpaperSearchimg.png"
                />
                <img
                  className="hover_img"
                  src="img/icon/videoDesktop/wallpaperSearchimghover.png"
                />
              </div>
            </SearchWrapper>
          </li>
          <SystemLi
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              handleEditDesktopMenu(DesktopMenuKey.WallpaperSettings);
            }}
          >
            <img src="img/icon/videoDesktop/setuphover.png" />
          </SystemLi>
          <li
            style={{
              opacity: 0.1,
              color: VideoDesktopColor.TitleColor,
            }}
          >
            |
          </li>
          {onAiPanelToggle && (
            <li style={{ marginLeft: 15 }}>
              <AiFloatingButton
                active={!!aiPanelVisible}
                onClick={onAiPanelToggle}
                tooltip="壁纸 AI 助手"
              />
            </li>
          )}
          <MinLi onClick={handleMin}>
            <img src="img/icon/videoDesktop/minimizehover.png" />
          </MinLi>

          <MinLi onClick={handleMinOrMax}>
            <img
              src={
                desktopApp.size == 'full'
                  ? 'img/icon/videoDesktop/stophover.png'
                  : 'img/icon/videoDesktop/open.png'
              }
            />
          </MinLi>

          <MinLi
            style={{
              marginRight: 15,
            }}
            onClick={handleClose}
          >
            <img src="img/icon/videoDesktop/close.png" />
          </MinLi>
        </RightUl>
      </Wrapper>
      <div className="resizecont topone" style={{ width: '100%' }}>
        <div className="flex">
          <div
            className="conrsz cursor-nw-resize"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="-1,-1"
          ></div>
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="-1,0"
          ></div>
        </div>
      </div>
      <div className="resizecont leftone" style={{ top: 0 }}>
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="0,-1"
          ></div>
        </div>
      </div>
      <div className="resizecont rightone" style={{ top: 0 }}>
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="0,1"
          ></div>
        </div>
      </div>
      <div className="resizecont bottomone" style={{ width: '100%' }}>
        <div className="flex">
          <div
            className="conrsz cursor-ne-resize"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="1,-1"
          ></div>
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="1,0"
          ></div>
          <div
            className="conrsz cursor-nw-resize"
            data-op="2"
            onMouseDown={toolDrag}
            data-vec="1,1"
          ></div>
        </div>
      </div>
    </>
  );
};

const MinLi = styled.li`
  opacity: 0.8;
  cursor: pointer;
  &:hover {
    opacity: 1;
  }
`;

const SystemLi = styled.li`
  opacity: 0.8;
  &:hover {
    opacity: 1;
  }
  cursor: pointer;
`;

const RightUl = styled.ul`
  height: 30px;
  display: flex;
  align-items: center;

  li {
    margin-left: 10px;
  }
`;

// info 搜索区容器：作为菜单 li 的内容容器使用 div，避免 li 嵌套 li 的非法 DOM
const SearchWrapper = styled.div`
  min-width: 200px;
  height: 32px;
  line-height: 30px;
  position: relative;
  font-size: 12px;
  color: ${VideoDesktopColor.TitleColor};
  #search_input {
    width: 99%;
    height: 30px;
    text-indent: 15px;
    opacity: 0.8;
    background: #21243a;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border: 1px solid rgba(0, 0, 0, 0.3);
    border-radius: 100px;
    color: ${VideoDesktopColor.TitleColor};
    &:focus {
      opacity: 0.8;
    }
    &:blur {
      opacity: 0.5;
    }
  }

  .wallpaperSearch .init_img {
    width: 60px;
    height: 30px;
    line-height: 30px;
    position: absolute;
    right: 0;
    top: 0;
    border-radius: 0 100px 100px 0;
    cursor: pointer;
  }

  .hover_img {
    display: none;
  }

  &:hover {
    .wallpaperSearch .init_img {
      display: none;
    }

    .wallpaperSearch .hover_img {
      display: inherit;
      width: 60px;
      height: 30px;
      line-height: 30px;
      position: absolute;
      right: 0;
      top: 0;
      border-radius: 0 100px 100px 0;
      cursor: pointer;
    }
  }
`;

const TitleLi = styled.li`
  min-width: 77px;
  align-items: center;
  font-size: 16px;
  font-weight: 600;
  color: ${VideoDesktopColor.TitleColor};
  display: flex;
  cursor: pointer;

  > img {
    margin-right: 3px;
  }
`;

const LeftUl = styled.ul`
  height: 30px;
  display: flex;
  align-items: center;

  li {
    margin-left: 15px;
  }
`;

const BackLi = styled.li`
  border: 1px solid ${VideoDesktopColor.ActionBorder};
  cursor: pointer;
  &:hover {
    img {
      opacity: 1;
      transition: all 0.5s;
    }
  }
`;

const NextLi = styled.li`
  border: 1px solid rgba(255, 255, 255, 0.1);
  cursor: pointer;
  &:hover {
    img {
      opacity: 1;
      transition: all 0.5s;
    }
  }
`;

const NextImg = styled.img`
  opacity: 0.4;
  transition: all 0.5s;
`;

const RefreshImg = styled.img`
  opacity: 0.8;
  cursor: pointer;
`;

const BackImg = styled.img`
  opacity: 0.4;
  transition: all 0.5s;
`;

const Wrapper = styled.div`
  width: 100%;
  height: 60px;
  background: ${VideoDesktopColor.background};
  position: relative;
  display: -webkit-flex;
  display: flex;
  justify-content: space-between;
  padding-top: 15px;
`;

const BoxWrapper = styled.div`
  width: 100%;
  height: 10px;
  position: absolute;
  bottom: 0;
`;

const LineX = styled.img`
  position: relative;
  transform: translate(224px, 1px);
  transition: all 0.5s;
`;

const BoxImg = styled.img`
  width: 100%;
  height: 1px;
`;
