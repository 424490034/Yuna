import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

// info 桌面应用窗口查看方式
export type DesktopAppViewMode = 'extraLarge' | 'large' | 'medium' | 'small';

// info 桌面文件窗口查看方式
export type DesktopFileViewMode =
  | DesktopAppViewMode
  | 'list'
  | 'details'
  | 'tiles'
  | 'content';

// info 常用文件排序字段
export type CommonFilesSortKey = 'name' | 'modifiedAt' | 'type' | 'size';

// info 常用文件排序方向
export type CommonFilesSortDirection = 'asc' | 'desc';

// info 常用文件排序状态
export type CommonFilesSortState = {
  key: CommonFilesSortKey;
  direction: CommonFilesSortDirection;
};

// info 查看方式上下文状态
export type WindowViewModeState = {
  desktopAppViewMode: DesktopAppViewMode;
  desktopFileViewMode: DesktopFileViewMode;
  commonFilesSortState: CommonFilesSortState;
  setDesktopAppViewMode: (viewMode: DesktopAppViewMode) => void;
  setDesktopFileViewMode: (viewMode: DesktopFileViewMode) => void;
  setCommonFilesSortState: (sortState: CommonFilesSortState) => void;
};

// info 桌面应用查看方式本地存储键
const DesktopAppViewModeStorageKey = 'macos-desktop-app-view-mode';

// info 桌面文件查看方式本地存储键
const DesktopFileViewModeStorageKey = 'macos-desktop-file-view-mode';

// info 常用文件排序状态本地存储键
const CommonFilesSortStateStorageKey = 'macos-common-files-sort-state';

// info 桌面应用查看方式集合
const DesktopAppViewModes: DesktopAppViewMode[] = [
  'extraLarge',
  'large',
  'medium',
  'small',
];

// info 桌面文件查看方式集合
const DesktopFileViewModes: DesktopFileViewMode[] = [
  'extraLarge',
  'large',
  'medium',
  'small',
  'list',
  'details',
  'tiles',
  'content',
];

// info 常用文件排序字段集合
const CommonFilesSortKeys: CommonFilesSortKey[] = [
  'name',
  'modifiedAt',
  'type',
  'size',
];

// info 常用文件排序方向集合
const CommonFilesSortDirections: CommonFilesSortDirection[] = ['asc', 'desc'];

// info 默认桌面应用查看方式
const DefaultDesktopAppViewMode: DesktopAppViewMode = 'medium';

// info 默认桌面文件查看方式
const DefaultDesktopFileViewMode: DesktopFileViewMode = 'medium';

// info 默认常用文件排序状态
const DefaultCommonFilesSortState: CommonFilesSortState = {
  key: 'name',
  direction: 'asc',
};

// info 查看方式上下文
const WindowViewModeContext = createContext<WindowViewModeState | undefined>(
  undefined,
);

// info 查看方式提供者参数
export type WindowViewModeProviderProps = {
  children: ReactNode;
};

// info 识别记录类型
const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

// info 校验桌面应用查看方式
const isDesktopAppViewMode = (
  value: unknown,
): value is DesktopAppViewMode => {
  return (
    typeof value === 'string' &&
    DesktopAppViewModes.includes(value as DesktopAppViewMode)
  );
};

// info 校验桌面文件查看方式
const isDesktopFileViewMode = (
  value: unknown,
): value is DesktopFileViewMode => {
  return (
    typeof value === 'string' &&
    DesktopFileViewModes.includes(value as DesktopFileViewMode)
  );
};

// info 校验常用文件排序字段
const isCommonFilesSortKey = (value: unknown): value is CommonFilesSortKey => {
  return (
    typeof value === 'string' &&
    CommonFilesSortKeys.includes(value as CommonFilesSortKey)
  );
};

// info 校验常用文件排序方向
const isCommonFilesSortDirection = (
  value: unknown,
): value is CommonFilesSortDirection => {
  return (
    typeof value === 'string' &&
    CommonFilesSortDirections.includes(value as CommonFilesSortDirection)
  );
};

// info 获取本地桌面应用查看方式
const getStoredDesktopAppViewMode = (): DesktopAppViewMode => {
  try {
    const storedViewMode = window.localStorage.getItem(
      DesktopAppViewModeStorageKey,
    );

    if (isDesktopAppViewMode(storedViewMode)) return storedViewMode;
  } catch {
    return DefaultDesktopAppViewMode;
  }

  return DefaultDesktopAppViewMode;
};

// info 获取本地桌面文件查看方式
const getStoredDesktopFileViewMode = (): DesktopFileViewMode => {
  try {
    const storedViewMode = window.localStorage.getItem(
      DesktopFileViewModeStorageKey,
    );

    if (isDesktopFileViewMode(storedViewMode)) return storedViewMode;
  } catch {
    return DefaultDesktopFileViewMode;
  }

  return DefaultDesktopFileViewMode;
};

// info 获取本地常用文件排序状态
const getStoredCommonFilesSortState = (): CommonFilesSortState => {
  try {
    const storedValue = window.localStorage.getItem(
      CommonFilesSortStateStorageKey,
    );

    if (!storedValue) return DefaultCommonFilesSortState;

    const parsedValue: unknown = JSON.parse(storedValue);

    if (!isRecord(parsedValue)) return DefaultCommonFilesSortState;
    if (!isCommonFilesSortKey(parsedValue.key))
      return DefaultCommonFilesSortState;
    if (!isCommonFilesSortDirection(parsedValue.direction))
      return DefaultCommonFilesSortState;

    return {
      key: parsedValue.key,
      direction: parsedValue.direction,
    };
  } catch {
    return DefaultCommonFilesSortState;
  }
};

// info 窗口查看方式Provider
export const WindowViewModeProvider = ({
  children,
}: WindowViewModeProviderProps) => {
  // info 桌面应用查看方式状态
  const [desktopAppViewMode, setDesktopAppViewModeState] =
    useState<DesktopAppViewMode>(getStoredDesktopAppViewMode);
  // info 桌面文件查看方式状态
  const [desktopFileViewMode, setDesktopFileViewModeState] =
    useState<DesktopFileViewMode>(getStoredDesktopFileViewMode);
  // info 常用文件排序状态
  const [commonFilesSortState, setCommonFilesSortStateState] =
    useState<CommonFilesSortState>(getStoredCommonFilesSortState);

  // info 设置桌面应用查看方式
  const setDesktopAppViewMode = useCallback(
    (viewMode: DesktopAppViewMode) => {
      setDesktopAppViewModeState(viewMode);
    },
    [],
  );

  // info 设置桌面文件查看方式
  const setDesktopFileViewMode = useCallback(
    (viewMode: DesktopFileViewMode) => {
      setDesktopFileViewModeState(viewMode);
    },
    [],
  );

  // info 设置常用文件排序状态
  const setCommonFilesSortState = useCallback(
    (sortState: CommonFilesSortState) => {
      setCommonFilesSortStateState(sortState);
    },
    [],
  );

  // info 持久化桌面应用查看方式
  useEffect(() => {
    try {
      window.localStorage.setItem(
        DesktopAppViewModeStorageKey,
        desktopAppViewMode,
      );
    } catch {
      return;
    }
  }, [desktopAppViewMode]);

  // info 持久化桌面文件查看方式
  useEffect(() => {
    try {
      window.localStorage.setItem(
        DesktopFileViewModeStorageKey,
        desktopFileViewMode,
      );
    } catch {
      return;
    }
  }, [desktopFileViewMode]);

  // info 持久化常用文件排序状态
  useEffect(() => {
    try {
      window.localStorage.setItem(
        CommonFilesSortStateStorageKey,
        JSON.stringify(commonFilesSortState),
      );
    } catch {
      return;
    }
  }, [commonFilesSortState]);

  // info 查看方式上下文值
  const value = useMemo(
    () => ({
      desktopAppViewMode,
      desktopFileViewMode,
      commonFilesSortState,
      setDesktopAppViewMode,
      setDesktopFileViewMode,
      setCommonFilesSortState,
    }),
    [
      commonFilesSortState,
      desktopAppViewMode,
      desktopFileViewMode,
      setCommonFilesSortState,
      setDesktopAppViewMode,
      setDesktopFileViewMode,
    ],
  );

  return (
    <WindowViewModeContext.Provider value={value}>
      {children}
    </WindowViewModeContext.Provider>
  );
};

// info 获取窗口查看方式上下文
export const useWindowViewMode = (): WindowViewModeState => {
  const context = useContext(WindowViewModeContext);

  if (!context) {
    throw new Error(
      'useWindowViewMode must be used within WindowViewModeProvider',
    );
  }

  return context;
};

