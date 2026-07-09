import React, { useContext, ReactNode, useState } from 'react';
import { SystemFolderPathResponse } from '../../../../../main/utils/nodeServer/server/computer/system/folderPath';
import { useSystemFolderPaths } from '../../../apis/computer/systemFolder';
import { QueryShareTaskResponse } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/query';
import { useShareFolderList } from '../apis/shareFolder';

type ShareFolderStoreProviderProps = {
  children: ReactNode;
};

type ShareFolderStore = {
  systemPaths?: SystemFolderPathResponse;
  operateOpen: boolean;
  onUpdateOperateOpen: (open: boolean) => void;
  taskData?: QueryShareTaskResponse;
  onRefreshList: () => void;
  refreshLoading: boolean;
};

const InitialShareFolderStore: ShareFolderStore = {
  systemPaths: [] as SystemFolderPathResponse,
  operateOpen: false,
  onUpdateOperateOpen: () => {},
  taskData: { list: [], total: 0 },
  onRefreshList: () => {},
  refreshLoading: false,
};

const ShareFolderStoreContext = React.createContext(InitialShareFolderStore);

export const ShareFolderStoreProvider = ({
  children,
}: ShareFolderStoreProviderProps) => {
  const [{ data: taskData, loading: refreshLoading }, refreshFetch] =
    useShareFolderList();

  const [{ data: systemPaths }] = useSystemFolderPaths();

  const [operateOpen, setOperateOpen] = useState(false);
  return (
    <ShareFolderStoreContext.Provider
      value={{
        systemPaths,
        operateOpen,
        taskData,
        onRefreshList: refreshFetch,
        onUpdateOperateOpen: setOperateOpen,
        refreshLoading,
      }}
    >
      {children}
    </ShareFolderStoreContext.Provider>
  );
};

export const useShareFolderStoreContext = () =>
  useContext(ShareFolderStoreContext);
