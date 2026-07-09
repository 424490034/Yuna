import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useMemo,
} from 'react';
import { LTCTabKeys } from '../consts/tab';

type UseLTCTabConfigProviderProps = {
  children: ReactNode;
};

type ParamsType = Record<string, unknown>;

type UseLTCTabConfig = {
  ltcTabKey: LTCTabKeys; // info 当前选中的tab
  updateLTCTabKey: (tabKey: LTCTabKeys, params?: ParamsType) => void; // info 修改tab函数
  params: ParamsType; // info tab参数
};

const InitialUseLTCTabConfig: UseLTCTabConfig = {
  ltcTabKey: LTCTabKeys.Download,
  updateLTCTabKey: () => undefined,
  params: {},
};

const UseLTCTabConfigContext = React.createContext(InitialUseLTCTabConfig);

export const UseLTCTabConfigProvider = ({
  children,
}: UseLTCTabConfigProviderProps) => {
  const [ltcTabKey, setLTCTabKey] = useState<LTCTabKeys>(LTCTabKeys.Download);
  const [params, setParams] = useState<ParamsType>({});

  const updateLTCTabKey = useCallback(
    (tabKey: LTCTabKeys, newParams?: ParamsType) => {
      setLTCTabKey(tabKey);
      if (newParams) {
        setParams(newParams);
      }
    },
    [],
  );

  const value = useMemo(
    () => ({
      ltcTabKey,
      updateLTCTabKey,
      params,
    }),
    [ltcTabKey, updateLTCTabKey, params],
  );

  return (
    <UseLTCTabConfigContext.Provider value={value}>
      {children}
    </UseLTCTabConfigContext.Provider>
  );
};

export const useLTCTabConfigContext = () => useContext(UseLTCTabConfigContext);
