import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { OverviewTabKeys, ProjectTabKeys } from '../consts/tab';
import { OperateFloorTabKeys } from '../pages/OperatingFloorPage/components/OperateFloorCard/consts/tab';
import { AllReducers } from '../../../reducers';
import { useDispatch, useSelector } from 'react-redux';
import { DefIcon } from '../../../reducers/apps';

type UseProjectTabConfigProviderProps = {
  children: ReactNode;
};

type ParamsType = Record<string, unknown>;

type UseProjectTabConfig = {
  projectTabKey: ProjectTabKeys; // info 顶部tabKey
  updateProjectTabKey: (
    tabKey: ProjectTabKeys,
    data?: RestChildTabProps
  ) => void; // info 修改顶部tab函数
  overviewTabKey: OverviewTabKeys; // info 总控室tabKey
  updateOverviewTabKey: (tabKey: OverviewTabKeys, params?: ParamsType) => void; // info 修改总控室tab函数
  operateFloorTabKey: OperateFloorTabKeys; // info 操作台tabKey
  updateOperateFloorTabKey: (
    tabKey: OperateFloorTabKeys,
    params?: ParamsType
  ) => void; // info 修改操作台tab操作
  isBrief: boolean;
  handleUpdateIsBrief: (enable: boolean) => void;
  params: ParamsType;
  projectApp: DefIcon;
};

const InitialUseProjectTabConfig: UseProjectTabConfig = {
  projectTabKey: ProjectTabKeys.Overview,
  updateProjectTabKey: () => undefined,
  overviewTabKey: OverviewTabKeys.DataBoard,
  updateOverviewTabKey: () => undefined,
  operateFloorTabKey: OperateFloorTabKeys.ProjectList,
  updateOperateFloorTabKey: () => undefined,
  isBrief: false,
  handleUpdateIsBrief: () => undefined,
  params: {},
  projectApp: {} as DefIcon,
};

const UseProjectTabConfigContext = React.createContext(
  InitialUseProjectTabConfig
);

type RestChildTabProps = {
  overviewTabKey?: OverviewTabKeys;
  params?: ParamsType;
  operateFloorTabKey?: OperateFloorTabKeys;
};

export const ObjectTabInitKeys = {
  operateFloorTabKey: OperateFloorTabKeys.ProjectList,
  overviewTabKey: OverviewTabKeys.DataBoard,
};

export const UseProjectTabConfigProvider = ({
  children,
}: UseProjectTabConfigProviderProps) => {
  const dispatch = useDispatch();

  const wnapp = useSelector((state: AllReducers) => state.apps.project);

  const [projectTabKey, setProjectTabKey] = useState<ProjectTabKeys>(
    ProjectTabKeys.Overview
  );

  // desc 总控室 - 子tab key
  const [overviewTabKey, setOverviewTabKey] = useState<OverviewTabKeys>(
    OverviewTabKeys.DataBoard
  );

  // desc 操作台 - 子tab key
  const [operateFloorTabKey, setOperateFloorTabKey] =
    useState<OperateFloorTabKeys>(OperateFloorTabKeys.ProjectList);

  const [params, setParams] = useState<ParamsType>({});
  // 判断是否收齐简略版
  const [isBrief, setIsBrief] = useState(true);

  useEffect(() => {
    if (!wnapp.hide && wnapp.params) {
      const pageParams = wnapp.params;
      if (pageParams.projectTabKey) {
        setProjectTabKey(pageParams.projectTabKey as ProjectTabKeys);
      }
      if (pageParams.overviewTabKey) {
        setOverviewTabKey(pageParams.overviewTabKey as OverviewTabKeys);
      }
      if (pageParams.operateFloorTabKey) {
        setOperateFloorTabKey(
          pageParams.operateFloorTabKey as OperateFloorTabKeys
        );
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

  const updateProjectTabKey = useCallback(
    (
      tabKey: ProjectTabKeys,
      {
        overviewTabKey,
        operateFloorTabKey,
        params = {},
      }: RestChildTabProps = ObjectTabInitKeys
    ) => {
      setProjectTabKey(tabKey);

      // 重置 overviewTabKey
      const resetKey = {
        [ProjectTabKeys.Overview]: () =>
          setOverviewTabKey(overviewTabKey ?? OverviewTabKeys.DataBoard),
        [ProjectTabKeys.OperatingFloor]: setOperateFloorTabKey(
          operateFloorTabKey ?? OperateFloorTabKeys.ProjectList
        ),
      };

      resetKey?.[tabKey]?.();

      setParams(params);
    },
    []
  );

  const updateOverviewTabKey = useCallback(
    (tabKey: OverviewTabKeys, params: ParamsType = {}) => {
      setOverviewTabKey(tabKey);
      setParams(params);
    },
    []
  );

  const handleUpdateIsBrief = useCallback((enable: boolean) => {
    setIsBrief(enable);
  }, []);

  const updateOperateFloorTabKey = useCallback(
    (tabKey: OperateFloorTabKeys, params: ParamsType = {}) => {
      setOperateFloorTabKey(tabKey);
      setParams(params);
    },
    []
  );
  return (
    <UseProjectTabConfigContext.Provider
      value={{
        projectTabKey,
        updateProjectTabKey,
        overviewTabKey,
        updateOverviewTabKey,
        isBrief,
        handleUpdateIsBrief,
        operateFloorTabKey,
        updateOperateFloorTabKey,
        params,
        projectApp: wnapp,
      }}
    >
      {children}
    </UseProjectTabConfigContext.Provider>
  );
};

export const useProjectTabConfigContext = () =>
  useContext(UseProjectTabConfigContext);
