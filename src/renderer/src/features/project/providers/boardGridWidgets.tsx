import React, { ReactNode, useCallback, useContext, useState } from 'react';
import { GridWidget } from '../components/GridLayout/GridLayout';

type BoardGridWidgets = {
  boardGridWidgets: GridWidget[];
  setBoardGridWidgets: (widgets: GridWidget[]) => void;
  addBoardGridWidget: (widget: GridWidget) => void;
  isOperate: boolean;
  setIsOperate: (v: boolean) => void;
};

const DefaultValue: BoardGridWidgets = {
  boardGridWidgets: [],
  setBoardGridWidgets: () => null,
  addBoardGridWidget: () => null,
  isOperate: false,
  setIsOperate: () => null,
};

const BoardGridWidgetsContext = React.createContext(DefaultValue);

type BoardGridWidgetsProviderProps = {
  children: ReactNode;
  initGridWidgets?: GridWidget[];
  handleGridWidgetsChange?: (data: GridWidget[]) => void;
};

export const BoardGridWidgetsProvider = ({
  children,
  initGridWidgets,
  handleGridWidgetsChange,
}: BoardGridWidgetsProviderProps) => {
  const [boardGridWidgets, setBoardGridWidgets] = useState<GridWidget[]>(
    initGridWidgets ?? []
  );

  const [isOperate, setIsOperate] = useState(false);

  const addBoardGridWidget = useCallback(
    (widget: GridWidget) => {
      setBoardGridWidgets([...boardGridWidgets, widget]);
      handleGridWidgetsChange?.([...boardGridWidgets, widget]);
    },
    [boardGridWidgets, handleGridWidgetsChange]
  );

  return (
    <BoardGridWidgetsContext.Provider
      value={{
        boardGridWidgets,
        isOperate,
        setBoardGridWidgets,
        addBoardGridWidget,
        setIsOperate,
      }}
    >
      {children}
    </BoardGridWidgetsContext.Provider>
  );
};

export const useBoardGridWidgetsContext = () =>
  useContext(BoardGridWidgetsContext);
