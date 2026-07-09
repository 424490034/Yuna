import { create } from 'zustand';
import { produce } from 'immer';
import {
  Bounds,
  EmiterRef,
  History,
  HistoryItem,
  HistoryItemType,
  WindowRect,
  CanvasContextRef,
} from '../types';
import zhCN, { Lang } from '../zh_CN';

/** 图片切片状态 */
interface ImageSlice {
  /** 截图数据URL */
  url: string | undefined;
  /** 已加载的图片元素 */
  image: HTMLImageElement | null;
  /** 截图宽度 */
  width: number;
  /** 截图高度 */
  height: number;
  /** 国际化语言包 */
  lang: Lang;
  /** 窗口列表 */
  windows: WindowRect[] | undefined;
  /** 显示器ID */
  displayId: number | undefined;
  /** 设置图片信息 */
  setImageInfo: (
    url: string | undefined,
    image: HTMLImageElement | null,
    width: number,
    height: number,
  ) => void;
  /** 设置窗口列表 */
  setWindows: (windows: WindowRect[] | undefined) => void;
}

/** 选区切片状态 */
interface BoundsSlice {
  /** 当前选区 */
  bounds: Bounds | null;
  /** 当前光标样式 */
  cursor: string | undefined;
  /** 设置选区 */
  setBounds: (bounds: Bounds | null) => void;
  /** 设置光标 */
  setCursor: (cursor: string | undefined) => void;
  /** 重置选区状态 */
  resetBounds: () => void;
}

/** 历史记录切片状态 */
interface HistorySlice {
  /** 历史记录栈 */
  history: History;
  /** 推入新操作 */
  pushHistory: <S, E>(action: HistoryItem<S, E>) => void;
  /** 弹出栈顶操作 */
  popHistory: () => void;
  /** 撤销 */
  undoHistory: () => void;
  /** 重做 */
  redoHistory: () => void;
  /** 设置历史记录 */
  setHistory: (history: History) => void;
  /** 选中操作 */
  selectHistory: <S, E>(action: HistoryItem<S, E>) => void;
  /** 清除选中 */
  clearSelectHistory: () => void;
  /** 重置历史记录 */
  resetHistory: () => void;
}

/** 操作切片状态 */
interface OperationSlice {
  /** 当前操作类型 */
  operation: string | undefined;
  /** 设置操作类型 */
  setOperation: (operation: string | undefined) => void;
  /** 重置操作类型 */
  resetOperation: () => void;
}

/** 事件监听器类型 */
type StoreEmiterListener = (...args: unknown[]) => unknown;

/** 事件发射器切片状态 */
interface EmiterSlice {
  /** 注册事件监听 */
  on: (event: string, listener: StoreEmiterListener) => void;
  /** 移除事件监听 */
  off: (event: string, listener: StoreEmiterListener) => void;
  /** 触发事件 */
  emit: (event: string, ...args: unknown[]) => void;
  /** 重置事件发射器 */
  resetEmiter: () => void;
}

/** Canvas上下文切片状态 */
interface CanvasSlice {
  /** 获取Canvas上下文ref */
  getCanvasContextRef: () => CanvasContextRef;
}

/** 事件发射器ref切片状态 */
interface EmiterRefSlice {
  /** 获取事件发射器ref */
  getEmiterRef: () => EmiterRef;
  /** 设置事件发射器ref */
  setEmiterRef: (ref: EmiterRef) => void;
}

/** 回调切片状态 */
interface CallSlice {
  /** 外部回调函数映射 */
  callProps: Record<string, unknown>;
  /** 设置回调属性 */
  setCallProps: (props: Record<string, unknown>) => void;
  /** 调用外部回调 */
  call: <T extends unknown[]>(funcName: string, ...args: T) => void;
}

/** 绘制属性切片状态 */
interface DrawPropsSlice {
  /** 画笔/箭头/矩形/椭圆粗细 */
  drawSize: number;
  /** 画笔/箭头/矩形/椭圆颜色 */
  drawColor: string;
  /** 文字字号 */
  textFontSize: number;
  /** 文字颜色 */
  textFontColor: string;
  /** 马赛克块大小 */
  mosaicSize: number;
  /** 设置画笔粗细 */
  setDrawSize: (size: number) => void;
  /** 设置画笔颜色 */
  setDrawColor: (color: string) => void;
  /** 设置文字字号 */
  setTextFontSize: (size: number) => void;
  /** 设置文字颜色 */
  setTextFontColor: (color: string) => void;
  /** 设置马赛克块大小 */
  setMosaicSize: (size: number) => void;
}

/** 截图组件全局状态 */
export type ScreenshotStore = ImageSlice &
  BoundsSlice &
  HistorySlice &
  OperationSlice &
  EmiterSlice &
  CanvasSlice &
  EmiterRefSlice &
  CallSlice &
  DrawPropsSlice;

/** 模块级Canvas上下文ref - 不受Zustand冻结影响 */
const _canvasContextRef: CanvasContextRef = { current: null };

/** 模块级事件发射器ref - 不受Zustand冻结影响 */
let _emiterRef: EmiterRef = { current: {} };

/** 直接设置Canvas上下文current值(不触发store更新,避免重渲染) */
export function setCanvasContextCurrent(
  ctx: CanvasRenderingContext2D | null,
): void {
  _canvasContextRef.current = ctx;
}

/** 创建截图组件Zustand Store */
export const useScreenshotStore = create<ScreenshotStore>()((set, get) => ({
  // ---- 图片切片 ----
  url: undefined,
  image: null,
  width: 0,
  height: 0,
  lang: zhCN,
  windows: undefined,
  displayId: undefined,
  setImageInfo: (url, image, width, height) => {
    set({ url, image, width, height });
  },
  setWindows: (windows) => {
    set({ windows });
  },

  // ---- 选区切片 ----
  bounds: null,
  cursor: 'move',
  setBounds: (bounds) => {
    set({ bounds });
  },
  setCursor: (cursor) => {
    set({ cursor });
  },
  resetBounds: () => {
    set({ bounds: null, cursor: 'move' });
  },

  // ---- 历史记录切片(使用Immer保证不可变) ----
  history: { index: -1, stack: [] },
  pushHistory: (action) => {
    set(
      produce((state: ScreenshotStore) => {
        const { index, stack } = state.history;
        stack.forEach((item) => {
          if (item.type === HistoryItemType.Source) {
            item.isSelected = false;
          }
        });
        if (action.type === HistoryItemType.Source) {
          stack.push({ ...action, isSelected: true });
        } else if (action.type === HistoryItemType.Edit) {
          stack.push({
            ...action,
            source: { ...action.source, isSelected: true },
          });
        } else {
          stack.push(action);
        }
        stack.splice(index + 1);
        state.history.index = stack.length - 1;
      }),
    );
  },
  popHistory: () => {
    set(
      produce((state: ScreenshotStore) => {
        state.history.stack.pop();
        state.history.index = state.history.stack.length - 1;
      }),
    );
  },
  undoHistory: () => {
    set(
      produce((state: ScreenshotStore) => {
        const { index, stack } = state.history;
        const item = stack[index];
        if (item) {
          if (item.type === HistoryItemType.Source) {
            item.isSelected = false;
          } else if (item.type === HistoryItemType.Edit) {
            item.source.editHistory.pop();
          }
        }
        state.history.index = index <= 0 ? -1 : index - 1;
      }),
    );
  },
  redoHistory: () => {
    set(
      produce((state: ScreenshotStore) => {
        const { index, stack } = state.history;
        const item = stack[index + 1];
        if (item) {
          if (item.type === HistoryItemType.Source) {
            item.isSelected = false;
          } else if (item.type === HistoryItemType.Edit) {
            item.source.editHistory.push(item);
          }
        }
        state.history.index =
          index >= stack.length - 1 ? stack.length - 1 : index + 1;
      }),
    );
  },
  setHistory: (history) => {
    set({ history: { ...history } });
  },
  selectHistory: (action) => {
    set(
      produce((state: ScreenshotStore) => {
        state.history.stack.forEach((item) => {
          if (item.type === HistoryItemType.Source) {
            item.isSelected = item === action;
          }
        });
      }),
    );
  },
  clearSelectHistory: () => {
    set(
      produce((state: ScreenshotStore) => {
        state.history.stack.forEach((item) => {
          if (item.type === HistoryItemType.Source) {
            item.isSelected = false;
          }
        });
      }),
    );
  },
  resetHistory: () => {
    set({ history: { index: -1, stack: [] } });
  },

  // ---- 操作切片 ----
  operation: undefined,
  setOperation: (operation) => {
    set({ operation });
  },
  resetOperation: () => {
    set({ operation: undefined });
  },

  // ---- 事件发射器切片(使用模块级变量避免冻结) ----
  on: (event, listener) => {
    const emiter = _emiterRef.current;
    console.log('[DEBUG-Store] on注册', {
      event,
      beforeCount: Array.isArray(emiter[event])
        ? (emiter[event] as unknown[]).length
        : 0,
    });
    if (Array.isArray(emiter[event])) {
      emiter[event] = [...emiter[event], listener];
    } else {
      emiter[event] = [listener];
    }
    console.log('[DEBUG-Store] on注册后', {
      event,
      afterCount: (emiter[event] as unknown[]).length,
    });
  },
  off: (event, listener) => {
    const emiter = _emiterRef.current;
    if (Array.isArray(emiter[event])) {
      emiter[event] = emiter[event].filter(
        (item: unknown) => item !== listener,
      );
    }
  },
  emit: (event, ...args) => {
    const emiter = _emiterRef.current;
    console.log('[DEBUG-Store] emit触发', {
      event,
      listenersCount: Array.isArray(emiter[event])
        ? (emiter[event] as unknown[]).length
        : 0,
      emiterKeys: Object.keys(emiter),
    });
    if (Array.isArray(emiter[event])) {
      emiter[event].forEach((listener: (...a: unknown[]) => unknown) =>
        listener(...args),
      );
    }
  },
  resetEmiter: () => {
    _emiterRef.current = {};
  },

  // ---- Canvas上下文切片(使用模块级变量避免冻结) ----
  getCanvasContextRef: () => {
    return _canvasContextRef;
  },

  // ---- 事件发射器ref切片(使用模块级变量避免冻结) ----
  getEmiterRef: () => {
    return _emiterRef;
  },
  setEmiterRef: (ref: EmiterRef) => {
    _emiterRef = ref;
  },

  // ---- 回调切片 ----
  callProps: {},
  setCallProps: (props) => {
    set({ callProps: props });
  },
  call: (funcName, ...args) => {
    const func = get().callProps[funcName];
    if (typeof func === 'function') {
      func(...args);
    }
  },

  // ---- 绘制属性切片 ----
  drawSize: 3,
  drawColor: '#ee5126',
  textFontSize: 18,
  textFontColor: '#000000',
  mosaicSize: 3,
  setDrawSize: (size) => {
    set({ drawSize: size });
  },
  setDrawColor: (color) => {
    set({ drawColor: color });
  },
  setTextFontSize: (size) => {
    set({ textFontSize: size });
  },
  setTextFontColor: (color) => {
    set({ textFontColor: color });
  },
  setMosaicSize: (size) => {
    set({ mosaicSize: size });
  },
}));

/** 全局重置函数 */
export function resetStore(): void {
  const store = useScreenshotStore.getState();
  store.resetHistory();
  store.resetBounds();
  store.resetOperation();
  store.resetEmiter();
  setCanvasContextCurrent(null);
}
