import RGL from 'react-grid-layout';
import type { TerminalPaneInfo } from '../types/terminalPane';

// Grid 总列数
export const TERMINAL_GRID_COLS = 12;

// Grid 总行数
export const TERMINAL_GRID_ROWS = 12;

/** 生成终端 Pane ID */
export const createTerminalPaneId = (): string => {
  return `terminal-pane-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

/** 生成终端 Pane 标题 */
export const createTerminalPaneTitle = (
  index: number,
  params: Pick<TerminalPaneInfo, 'projectName'> & { title?: string },
): string => {
  if (params.title && params.projectName) {
    return `${params.projectName} | ${params.title}`;
  }

  if (params.title) {
    return params.title;
  }

  if (params.projectName) {
    return params.projectName;
  }

  return `终端 ${index}`;
};

/** 生成默认终端 Pane */
export const createDefaultTerminalPane = (
  params: Omit<Partial<TerminalPaneInfo>, 'id'> = {},
): TerminalPaneInfo => {
  return {
    id: createTerminalPaneId(),
    title: createTerminalPaneTitle(1, params),
    sessionId: params.sessionId,
    projectId: params.projectId,
    projectName: params.projectName,
    path: params.path,
    order: params.order,
    autoExec: params.autoExec,
  };
};

/** 生成新增终端 Pane */
export const createNextTerminalPane = (
  index: number,
  params: Omit<Partial<TerminalPaneInfo>, 'id'> = {},
): TerminalPaneInfo => {
  return {
    id: createTerminalPaneId(),
    title: createTerminalPaneTitle(index, params),
    sessionId: params.sessionId,
    projectId: params.projectId,
    projectName: params.projectName,
    path: params.path,
    order: params.order,
    autoExec: params.autoExec,
  };
};

/** 计算终端 Grid 均分布局 */
export const createEvenGridLayout = (panes: TerminalPaneInfo[]): RGL.Layout[] => {
  const count = panes.length;

  if (count === 0) {
    return [];
  }

  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const layoutRows = rows === 1 && count > 1 ? 2 : rows;
  const baseWidth = Math.floor(TERMINAL_GRID_COLS / columns);
  const baseHeight = Math.floor(TERMINAL_GRID_ROWS / layoutRows);

  return panes.map((pane, index) => {
    const columnIndex = index % columns;
    const rowIndex = Math.floor(index / columns);
    const isLastColumn = columnIndex === columns - 1;
    const isLastRow = rowIndex === layoutRows - 1;
    const width = isLastColumn
      ? TERMINAL_GRID_COLS - baseWidth * columnIndex
      : baseWidth;
    const height = isLastRow
      ? TERMINAL_GRID_ROWS - baseHeight * rowIndex
      : baseHeight;

    return {
      i: pane.id,
      x: columnIndex * baseWidth,
      y: rowIndex * baseHeight,
      w: width,
      h: height,
      minW: 3,
      minH: 3,
    };
  });
};
