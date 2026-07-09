import React, { useContext, ReactNode, useCallback, useState } from 'react';
import { BasicsStatResponse } from '../../../../../main/utils/nodeServer/types/project/statistics';
import { useBasicsProjectStat } from '../apis/project';
import { ProjectFilterKeys } from '../../../../../main/utils/nodeServer/types';

type UseBasicsStatConfigProviderProps = {
  children: ReactNode;
};

type UseBasicsStatConfig = {
  statType: ProjectFilterKeys;
  basicsStat: BasicsStatResponse;
  statLoading: boolean;
  onReFetchBasicsStat: (type?: ProjectFilterKeys) => void;
};

const InitialUseBasicsStatConfig: UseBasicsStatConfig = {
  statType: ProjectFilterKeys.Week,
  basicsStat: {} as BasicsStatResponse,
  statLoading: false,
  onReFetchBasicsStat: () => null,
};

const UseBasicsStatConfigContext = React.createContext(
  InitialUseBasicsStatConfig
);

export const UseBasicsStatConfigProvider = ({
  children,
}: UseBasicsStatConfigProviderProps) => {
  const [statType, setStatType] = useState<ProjectFilterKeys>(
    ProjectFilterKeys.Week
  );

  const [
    { data: basicsStat = {} as BasicsStatResponse, loading: statLoading },
    refetchBasicsProjectStat,
  ] = useBasicsProjectStat();

  const handleReFetchBasicsStat = useCallback(
    (type?: ProjectFilterKeys) => {
      const filterType = type ? type : statType;

      setStatType(filterType);
      refetchBasicsProjectStat({
        data: {
          type: filterType,
        },
      });
    },
    [refetchBasicsProjectStat, statType]
  );

  return (
    <UseBasicsStatConfigContext.Provider
      value={{
        statType,
        basicsStat: basicsStat,
        statLoading: statLoading,
        onReFetchBasicsStat: handleReFetchBasicsStat,
      }}
    >
      {children}
    </UseBasicsStatConfigContext.Provider>
  );
};

export const useBasicsStatConfigContext = () =>
  useContext(UseBasicsStatConfigContext);
