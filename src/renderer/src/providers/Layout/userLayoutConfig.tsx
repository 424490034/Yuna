import React, { useContext, useState, ReactNode, useCallback } from 'react';

type UserLayoutConfigProps = {
  children: ReactNode;
};

type UserLayoutConfig = {
  boardOpen: boolean;
  fold: boolean;
  handleBoardCheck: () => void;
  handleFoldCheck: () => void;
};

const InitialUserLayoutConfig: UserLayoutConfig = {
  boardOpen: false,
  fold: false,
  handleBoardCheck: () => undefined,
  handleFoldCheck: () => undefined,
};

const UserLayoutConfigContext = React.createContext(InitialUserLayoutConfig);

export const UserLayoutConfigProvider = ({
  children,
}: UserLayoutConfigProps) => {
  // info 核心展示区
  const [boardOpen, setBoardOpen] = useState(false);

  // info 操作栏
  const [fold, setFold] = useState(false);

  const handleBoardCheck = useCallback(() => {
    setBoardOpen(!boardOpen);
  }, [boardOpen]);

  const handleFoldCheck = useCallback(() => {
    setFold(!fold);
  }, [fold]);

  return (
    <UserLayoutConfigContext.Provider
      value={{
        boardOpen,
        handleBoardCheck,
        fold,
        handleFoldCheck,
      }}
    >
      {children}
    </UserLayoutConfigContext.Provider>
  );
};

export const useUserLayoutConfigContext = () =>
  useContext(UserLayoutConfigContext);
