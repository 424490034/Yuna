import React, { useContext, ReactNode, useState, useCallback } from 'react';
import { AiKeys } from '../consts/tabs';
import { AllReducers } from '../../../reducers';
import { useSelector } from 'react-redux';
import { DefIcon } from '../../../reducers/apps';

type AiTabConfigProviderProps = {
  children: ReactNode;
};

type AiTabConfig = {
  activeTabKey: AiKeys;
  onUpdateTabKey: (tabKey: AiKeys) => void;
  wnapp: DefIcon;
};

const InitialAiTabConfig: AiTabConfig = {
  activeTabKey: AiKeys.OperatingFloor,
  onUpdateTabKey: () => {},
  wnapp: {} as DefIcon,
};

const AiTabConfigContext = React.createContext(InitialAiTabConfig);

export const AiTabConfigProvider = ({ children }: AiTabConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.aiAgent);

  const [activeTabKey, setActiveTabKey] = useState<AiKeys>(
    AiKeys.OperatingFloor,
  );

  const handleUpdateTabKey = useCallback((tabKey: AiKeys) => {
    setActiveTabKey(tabKey);
  }, []);

  return (
    <AiTabConfigContext.Provider
      value={{
        wnapp,
        activeTabKey,
        onUpdateTabKey: handleUpdateTabKey,
      }}
    >
      {children}
    </AiTabConfigContext.Provider>
  );
};

export const useAiTabConfigContext = () => useContext(AiTabConfigContext);
