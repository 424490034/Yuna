import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDispatch } from 'react-redux';
import { Icon, SnapScreen } from '../../../../components/General';
import styled, { CSSProperties } from 'styled-components';
import { TerminalTabCard } from './TerminalTabCard';
import { TerminalActions } from './TerminalActions';
import { AiFloatingButton } from '../../../../components/ai/base/AiFloatingButton';

export type TerminalTabItem = {
  key: string;
  label: string;
  closable?: boolean;
};

export type TerminalTabProps = {
  tabs: TerminalTabItem[];
  tabKey: string;
  handleTabKey: (tabKey: string) => void;
  handleDeleteTabKey: (tabKey: string) => void;
  moreVisible: boolean;
  setMoreVisible: (vis: boolean) => void;
};

type ToolBarProps = {
  app?: string;
  icon?: string;
  size?: string;
  name?: string;
  invert?: boolean;
  bg?: string;
  dim?: CSSProperties;
  terminalTabProps: TerminalTabProps;
  // info AI 面板是否可见
  aiPanelVisible?: boolean;
  // info 切换 AI 面板回调
  onAiPanelToggle?: () => void;
};

export const ToolBar = ({
  app,
  icon,
  size,
  name,
  invert,
  bg,
  dim,
  terminalTabProps,
  aiPanelVisible,
  onAiPanelToggle,
}: ToolBarProps) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const dispatch = useDispatch();

  const [snap, setSnap] = useState(false);

  const { tabs, moreVisible, setMoreVisible } = terminalTabProps;

  const [tabWidth, setTabWidth] = useState<number>();

  const tabSize = useMemo(() => {
    if (tabWidth && tabWidth > 300) {
      return Math.floor((tabWidth - 100) / 200);
    }
    return 1;
  }, [tabWidth]);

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

  const stopDefault = useCallback(
    (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      e.stopPropagation();
      e.preventDefault();
    },
    []
  );

  const handleResize = useCallback(() => {
    requestAnimationFrame(() => {
      setTabWidth(wrapperRef?.current?.clientWidth);
    });
  }, []);

  useEffect(() => {
    handleResize();
    setTimeout(() => {
      handleResize();
    }, 200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrapperRef.current?.clientWidth, size, dim]);

  useEffect(() => {
    window.addEventListener('resize', handleResize, true);

    return () => {
      window.removeEventListener('resize', handleResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <TooltipWrapper
        className="toolbar"
        style={{
          background: bg,
        }}
      >
        <TitleWrapper
          className="topInfo flex items-center"
          onClick={toolClick}
          onMouseDown={toolDrag}
          data-op="0"
          ref={wrapperRef}
        >
          {tabs.length > 0 ? (
            <>
              <TabsWrapper onClick={stopDefault} onMouseDown={stopDefault}>
                {tabs.slice(0, tabSize).map((item) => {
                  return (
                    <TerminalTabCard
                      key={item.key}
                      tabKey={item.key}
                      label={item.label}
                      icon={icon as string}
                      handleDeleteTabKey={terminalTabProps.handleDeleteTabKey}
                      handleTabKey={terminalTabProps.handleTabKey}
                      selectKey={terminalTabProps.tabKey}
                      isCloseBtn={tabs.length === 1 || item.key === 'init-key'}
                    />
                  );
                })}
              </TabsWrapper>
              <TerminalActions
                moreVisible={moreVisible}
                setMoreVisible={setMoreVisible}
                tabs={tabs.slice(tabSize)}
                selectKey={terminalTabProps.tabKey}
                handleTabKey={terminalTabProps.handleTabKey}
              />
            </>
          ) : (
            <>
              <Icon src={icon} width={14} />
              <div className="appFullName text-xss">{name}</div>
            </>
          )}
        </TitleWrapper>
        <ActbtnsWrapper className="actbtns flex items-center">
          {/* AI 面板切换按钮 */}
          {onAiPanelToggle && (
            <AiFloatingButton
              active={!!aiPanelVisible}
              onClick={onAiPanelToggle}
              tooltip="终端 AI 助手"
            />
          )}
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

const TooltipWrapper = styled.div`
  background-color: #1c1f2a;
  border-radius: 12px 12px 0 0;
  height: 38px;
`;

const TitleWrapper = styled.div`
  color: #fff;
  cursor: move;
  padding-right: 24px;
  flex: 1;
  display: flex;
  align-items: center;
`;

const ActbtnsWrapper = styled.div`
  color: #fff;
  cursor: pointer;
  margin-left: 24px;

  min-width: 92px;
`;

const TabsWrapper = styled.div`
  margin-top: 9px;
  height: calc(100% - 9px);
  display: flex;
`;
