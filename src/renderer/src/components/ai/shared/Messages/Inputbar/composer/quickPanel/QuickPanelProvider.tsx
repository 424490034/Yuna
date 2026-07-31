// info QuickPanelProvider — 面板状态管理 Context Provider
// info 管理面板的打开/关闭、列表更新、选中状态、键盘事件等
// info 基于 Cherry Studio QuickPanel 设计规范迁移
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  QuickPanelCallBackOptions,
  QuickPanelCloseAction,
  QuickPanelContextType,
  QuickPanelFilterFn,
  QuickPanelKeyDownEvent,
  QuickPanelKeyDownHandler,
  QuickPanelListItem,
  QuickPanelOpenOptions,
  QuickPanelSortFn,
  QuickPanelTriggerInfo,
} from './types';

// info 面板 Context
const QuickPanelContext = createContext<QuickPanelContextType | null>(null);

// info 注册的键盘事件处理器
interface RegisteredKeyDownHandler {
  generation: number;
  handler: QuickPanelKeyDownHandler;
}

// info 面板 Provider 组件
const QuickPanelProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [symbol, setSymbol] = useState<string>('');

  const [list, setList] = useState<QuickPanelListItem[]>([]);
  const [title, setTitle] = useState<string | undefined>();
  const [defaultIndex, setDefaultIndex] = useState<number>(-1);
  const [pageSize, setPageSize] = useState<number>(7);
  const [multiple, setMultiple] = useState<boolean>(false);
  const [readOnly, setReadOnly] = useState<boolean>(false);
  const [manageListExternally, setManageListExternally] = useState<boolean>(false);
  const [triggerInfo, setTriggerInfo] = useState<QuickPanelTriggerInfo | undefined>();
  const [queryAnchor, setQueryAnchor] = useState<number | undefined>();
  const [trackInputQuery, setTrackInputQuery] = useState<boolean>(false);
  const [initialSearchText, setInitialSearchText] = useState<string | undefined>();
  const [parentPanel, setParentPanel] = useState<QuickPanelOpenOptions | undefined>();
  const [filterFn, setFilterFn] = useState<QuickPanelFilterFn | undefined>();
  const [sortFn, setSortFn] = useState<QuickPanelSortFn | undefined>();
  const [onClose, setOnClose] = useState<
    ((options: Partial<QuickPanelCallBackOptions>) => void) | undefined
  >();
  const [beforeAction, setBeforeAction] = useState<
    ((options: QuickPanelCallBackOptions) => void) | undefined
  >();
  const [afterAction, setAfterAction] = useState<
    ((options: QuickPanelCallBackOptions) => void) | undefined
  >();
  const [lastCloseAction, setLastCloseAction] = useState<QuickPanelCloseAction | undefined>(
    undefined,
  );
  const [fillToAvailableHeight, setFillToAvailableHeight] = useState(false);

  const clearTimer = useRef<number | null>(null);
  const keyDownHandlerRef = useRef<RegisteredKeyDownHandler | undefined>(undefined);
  const isMountedRef = useRef(true);
  const isVisibleRef = useRef(isVisible);
  const contextRef = useRef<QuickPanelContextType | null>(null);
  const panelGenerationRef = useRef(0);
  const generatedItemIdsRef = useRef(new WeakMap<QuickPanelListItem, string>());
  const generatedItemIdCounterRef = useRef(0);

  isVisibleRef.current = isVisible;

  // info 确保列表项有唯一 ID
  const ensureListItemIds = useCallback((items: QuickPanelListItem[]) => {
    const usedIds = new Set<string>();

    return items.map((item, index) => {
      if (item.id && !usedIds.has(item.id)) {
        usedIds.add(item.id);
        return item;
      }

      let id = generatedItemIdsRef.current.get(item);
      if (!id || usedIds.has(id)) {
        id = `quick-panel-item-${panelGenerationRef.current}-${index}-${generatedItemIdCounterRef.current}`;
        generatedItemIdCounterRef.current += 1;
        generatedItemIdsRef.current.set(item, id);
      }

      usedIds.add(id);
      return { ...item, id };
    });
  }, []);

  // info 更新项选中状态
  const updateItemSelection = useCallback(
    (targetItem: QuickPanelListItem, isSelected: boolean) => {
      setList((prevList) => {
        const refIndex = prevList.findIndex((item) => item === targetItem);
        if (refIndex !== -1) {
          return prevList.map((item, idx) =>
            idx === refIndex ? { ...item, isSelected } : item,
          );
        }

        if (!targetItem.id) return prevList;

        return prevList.map((item) =>
          item.id === targetItem.id ? { ...item, isSelected } : item,
        );
      });
    },
    [],
  );

  // info 更新整个列表
  const updateList = useCallback(
    (newList: QuickPanelListItem[]) => {
      setList(ensureListItemIds(newList));
    },
    [ensureListItemIds],
  );

  // info 打开面板
  const open = useCallback(
    (options: QuickPanelOpenOptions) => {
      if (clearTimer.current) {
        window.clearTimeout(clearTimer.current);
        clearTimer.current = null;
      }

      panelGenerationRef.current += 1;
      setLastCloseAction(undefined);
      setTitle(options.title);
      setList(ensureListItemIds(options.list));
      const nextDefaultIndex =
        typeof options.defaultIndex === 'number' ? Math.max(-1, options.defaultIndex) : -1;
      setDefaultIndex(nextDefaultIndex);
      setPageSize(options.pageSize ?? 7);
      setMultiple(options.multiple ?? false);
      setReadOnly(options.readOnly ?? false);
      setManageListExternally(options.manageListExternally ?? false);
      setSymbol(options.symbol);
      setTriggerInfo(options.triggerInfo);
      setQueryAnchor(options.queryAnchor ?? options.triggerInfo?.position);
      setTrackInputQuery(options.trackInputQuery ?? false);
      setInitialSearchText(options.initialSearchText);
      setParentPanel(options.parentPanel);

      setOnClose(() => options.onClose);
      setBeforeAction(() => options.beforeAction);
      setAfterAction(() => options.afterAction);
      setFilterFn(() => options.filterFn);
      setSortFn(() => options.sortFn);

      isVisibleRef.current = true;
      setIsVisible(true);
    },
    [ensureListItemIds],
  );

  // info 关闭面板
  const close = useCallback(
    (action?: QuickPanelCloseAction, searchText?: string) => {
      if (!isMountedRef.current) return;

      panelGenerationRef.current += 1;
      isVisibleRef.current = false;
      setIsVisible(false);
      setLastCloseAction(action);
      onClose?.({
        action,
        searchText,
        item: {} as QuickPanelListItem,
        context: contextRef.current!,
      });

      clearTimer.current = window.setTimeout(() => {
        clearTimer.current = null;
        if (!isMountedRef.current) return;

        setList([]);
        setOnClose(undefined);
        setBeforeAction(undefined);
        setAfterAction(undefined);
        setFilterFn(undefined);
        setSortFn(undefined);
        setTitle(undefined);
        setSymbol('');
        setTriggerInfo(undefined);
        setQueryAnchor(undefined);
        setTrackInputQuery(false);
        setInitialSearchText(undefined);
        setParentPanel(undefined);
        setManageListExternally(false);
        setReadOnly(false);
      }, 200);
    },
    [onClose],
  );

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      if (clearTimer.current) {
        window.clearTimeout(clearTimer.current);
        clearTimer.current = null;
      }
    };
  }, []);

  // info 注册键盘事件处理器
  const registerKeyDownHandler = useCallback(
    (handler: QuickPanelKeyDownHandler | undefined) => {
      const registeredHandler = handler
        ? { generation: panelGenerationRef.current, handler }
        : undefined;
      keyDownHandlerRef.current = registeredHandler;

      return () => {
        if (keyDownHandlerRef.current === registeredHandler) {
          keyDownHandlerRef.current = undefined;
        }
      };
    },
    [],
  );

  // info 分发键盘事件
  const dispatchKeyDown = useCallback((event: QuickPanelKeyDownEvent) => {
    if (!isVisibleRef.current) return false;
    const registeredHandler = keyDownHandlerRef.current;
    if (
      !registeredHandler ||
      registeredHandler.generation !== panelGenerationRef.current
    )
      return false;
    return registeredHandler.handler(event);
  }, []);

  // info 获取面板代数
  const getPanelGeneration = useCallback(() => panelGenerationRef.current, []);

  const value = useMemo(
    () => ({
      open,
      close,
      updateItemSelection,
      updateList,
      isVisible,
      symbol,
      list,
      title,
      defaultIndex,
      pageSize,
      multiple,
      readOnly,
      manageListExternally,
      triggerInfo,
      queryAnchor,
      trackInputQuery,
      initialSearchText,
      parentPanel,
      lastCloseAction,
      filterFn,
      sortFn,
      fillToAvailableHeight,
      setFillToAvailableHeight,
      dispatchKeyDown,
      getPanelGeneration,
      registerKeyDownHandler,
      onClose,
      beforeAction,
      afterAction,
    }),
    [
      open,
      close,
      updateItemSelection,
      updateList,
      dispatchKeyDown,
      getPanelGeneration,
      registerKeyDownHandler,
      isVisible,
      symbol,
      list,
      title,
      defaultIndex,
      pageSize,
      multiple,
      readOnly,
      manageListExternally,
      triggerInfo,
      queryAnchor,
      trackInputQuery,
      initialSearchText,
      parentPanel,
      lastCloseAction,
      filterFn,
      sortFn,
      fillToAvailableHeight,
      onClose,
      beforeAction,
      afterAction,
    ],
  );

  contextRef.current = value;

  return <QuickPanelContext value={value}>{children}</QuickPanelContext>;
};

export { QuickPanelContext, QuickPanelProvider };