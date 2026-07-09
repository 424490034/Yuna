import React, { useContext, ReactNode, useCallback, useState } from 'react';
import { FoldKeys } from '../consts/fold';
import { useLatestStorageValue } from '../../../hooks/useLatestStorageValue';
import { StorageKey } from '../../../consts/storage';

type UseProjectConfigProviderProps = {
  children: ReactNode;
  containerId: string;
};

type FoldEnables = Record<FoldKeys, boolean>;

type UseProjectConfig = {
  createEnable: boolean;
  foldEnables: FoldEnables;
  containerId: string;
  handleUpdateFoldList: (foldKey: FoldKeys, enable: boolean) => void;
  handleUpdateCreateEnable: () => void;
};

const InitFoldList = {
  [FoldKeys.Collect]: true,
  [FoldKeys.All]: true,
  [FoldKeys.JSProject]: true,
};

const InitialUseProjectConfig: UseProjectConfig = {
  createEnable: false,
  foldEnables: InitFoldList,
  containerId: '',
  handleUpdateFoldList: () => undefined,
  handleUpdateCreateEnable: () => undefined,
};

const UseProjectConfigContext = React.createContext(InitialUseProjectConfig);

export const UseProjectConfigProvider = ({
  children,
  containerId,
}: UseProjectConfigProviderProps) => {
  // 判断是否展开新建弹框
  const [createEnable, setCreateEnable] = useState(false);

  // 判断收藏项目是否需要展开 默认展开
  const [foldEnables = InitFoldList, setFoldList] =
    useLatestStorageValue<FoldEnables>(StorageKey.ProjectFoldEnables);

  const handleUpdateFoldList = useCallback(
    (foldKey: FoldKeys, enable: boolean) => {
      setFoldList({
        ...foldEnables,
        [foldKey]: enable,
      });
    },
    [foldEnables, setFoldList],
  );

  const handleUpdateCreateEnable = useCallback(() => {
    setCreateEnable(!createEnable);
  }, [createEnable]);

  return (
    <UseProjectConfigContext.Provider
      value={{
        containerId,
        foldEnables,
        createEnable,
        handleUpdateFoldList,
        handleUpdateCreateEnable,
      }}
    >
      {children}
    </UseProjectConfigContext.Provider>
  );
};

export const useUseProjectConfigContext = () =>
  useContext(UseProjectConfigContext);
