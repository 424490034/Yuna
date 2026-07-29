import React, {
  MouseEvent,
  ReactElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
// import composeImage from './composeImage';
import './icons/iconfont.scss';
import { ScreenshotsContainer } from './styles';
import ScreenshotsBackground from './ScreenshotsBackground';
import ScreenshotsCanvas from './ScreenshotsCanvas';
import ScreenshotsContext from './ScreenshotsContext';
import ScreenshotsOperations from './ScreenshotsOperations';
import { Bounds, Emiter, History, WindowRect } from './types';
import useGetLoadedImage from './useGetLoadedImage';
import zhCN, { Lang } from './zh_CN';

export interface ScreenshotsProps {
  url?: string;
  width: number;
  height: number;
  lang?: Partial<Lang>;
  className?: string;
  windows?: WindowRect[];
  displayId?: number;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  [key: string]: unknown;
}

export default function Screenshots({
  url,
  width,
  height,
  lang,
  className,
  ...props
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: ScreenshotsProps): ReactElement<any> {
  const image = useGetLoadedImage(url);
  const canvasContextRef = useRef<CanvasRenderingContext2D>(null);
  const emiterRef = useRef<Emiter>({});
  const [history, setHistory] = useState<History>({
    index: -1,
    stack: [],
  });
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [cursor, setCursor] = useState<string | undefined>('move');
  const [operation, setOperation] = useState<string | undefined>(undefined);

  const store = {
    url,
    width,
    height,
    image,
    lang: {
      ...zhCN,
      ...lang,
    },
    emiterRef,
    canvasContextRef,
    history,
    bounds,
    cursor,
    operation,
    windows: props.windows as WindowRect[] | undefined,
    displayId: props.displayId as number | undefined,
  };

  useLayoutEffect(() => {
    void props.windows;
  }, [props.windows]);

  const call = useCallback(
    <T extends unknown[]>(funcName: string, ...args: T) => {
      const func = props[funcName];
      if (typeof func === 'function') {
        func(...args);
      }
    },
    [props],
  );

  const dispatcher = {
    call,
    setHistory,
    setBounds,
    setCursor,
    setOperation,
  };

  const classNames: string[] = [];

  if (className) {
    classNames.push(className);
  }

  const reset = () => {
    emiterRef.current = {};
    setHistory({
      index: -1,
      stack: [],
    });
    setBounds(null);
    setCursor('move');
    setOperation(undefined);
  };

  const onContextMenu = useCallback(
    (e: MouseEvent) => {
      if (e.button !== 2) {
        return;
      }
      e.preventDefault();
      call('onCancel');
      reset();
    },
    [call],
  );

  // url变化，重置截图区域
  useLayoutEffect(() => {
    reset();
  }, [url]);

  return (
    <ScreenshotsContext.Provider value={{ store, dispatcher }}>
      <ScreenshotsContainer
        className={classNames.join(' ')}
        style={{ width, height }}
        onContextMenu={onContextMenu}
      >
        <ScreenshotsBackground />
        <ScreenshotsCanvas ref={canvasContextRef} />
        <ScreenshotsOperations />
      </ScreenshotsContainer>
    </ScreenshotsContext.Provider>
  );
}
