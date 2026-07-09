import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { AllReducers } from '../../../reducers';
import { useDispatch, useSelector } from 'react-redux';
import { ChromeMenuKey } from '../consts/chromeMenu';
import { DefIcon } from '../../../reducers/apps';

type ChromeMenuConfigConfigProviderProps = {
  children: ReactNode;
};

type ParamsType = Record<string, unknown>;

type UseChromeMenuConfigConfig = {
  chromeMenuKey: ChromeMenuKey; // info 顶部tabKey
  handleEditChromeMenu: (
    tabKey: ChromeMenuKey,
    config?: RestChildTabProps,
  ) => void; // info 修改顶部tab函数
  params: ParamsType;
  chromeApp: DefIcon;
};

type RestChildTabProps = {
  params?: ParamsType;
};

const InitialChromeMenuConfigConfig: UseChromeMenuConfigConfig = {
  chromeMenuKey: ChromeMenuKey.ChromeLibrary,
  handleEditChromeMenu: () => undefined,
  params: {},
  chromeApp: {} as DefIcon,
};

const ChromeMenuConfigConfigContext = React.createContext(
  InitialChromeMenuConfigConfig,
);

export const ChromeMenuConfigConfigProvider = ({
  children,
}: ChromeMenuConfigConfigProviderProps) => {
  const dispatch = useDispatch();

  const wnapp = useSelector((state: AllReducers) => state.apps.chrome);

  const [chromeMenuKey, setProjectTabKey] = useState<ChromeMenuKey>(
    ChromeMenuKey.ChromeLibrary,
  );

  const [params, setParams] = useState<ParamsType>({});

  useEffect(() => {
    if (!wnapp.hide && wnapp.params) {
      const pageParams = wnapp.params;
      if (pageParams.chromeMenuKey) {
        setProjectTabKey(pageParams.chromeMenuKey as ChromeMenuKey);
      }

      if (pageParams.params) {
        setParams(pageParams.params as ParamsType);
      }

      dispatch({
        payload: 'clearParams',
        type: 'PROJECT',
      });
    }
  }, [dispatch, wnapp.hide, wnapp.params]);

  const handleEditChromeMenu = useCallback(
    (tabKey: ChromeMenuKey, { params = {} }: RestChildTabProps = {}) => {
      setProjectTabKey(tabKey);

      if (params) setParams(params);
    },
    [],
  );

  return (
    <ChromeMenuConfigConfigContext.Provider
      value={{
        chromeMenuKey,
        handleEditChromeMenu,
        chromeApp: wnapp,
        params,
      }}
    >
      {children}
    </ChromeMenuConfigConfigContext.Provider>
  );
};

export const useChromeMenuConfigContext = () =>
  useContext(ChromeMenuConfigConfigContext);
