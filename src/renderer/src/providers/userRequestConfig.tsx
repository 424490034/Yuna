import React, { useContext, ReactNode, useState, useCallback } from 'react';
import { RequestType } from '../consts/request';

type UserRequestProviderProps = {
  children: ReactNode;
};

type UserRequestConfig = {
  isSocket: boolean;
  requestType: RequestType;
  updateRequestType: (type: RequestType) => void;
};

const InitialUserRequestConfig: UserRequestConfig = {
  isSocket: true,
  requestType: RequestType.Request,
  updateRequestType: () => undefined,
};

const UserRequestConfigContext = React.createContext(InitialUserRequestConfig);

export const UserRequestProvider = ({ children }: UserRequestProviderProps) => {
  const [requestType, setRequestType] = useState(RequestType.Socket);

  const updateRequestType = useCallback((type: RequestType) => {
    setRequestType(type);
  }, []);

  return (
    <UserRequestConfigContext.Provider
      value={{
        isSocket: requestType === RequestType.Socket,
        requestType,
        updateRequestType,
      }}
    >
      {children}
    </UserRequestConfigContext.Provider>
  );
};

export const useUserRequestContext = () => useContext(UserRequestConfigContext);
