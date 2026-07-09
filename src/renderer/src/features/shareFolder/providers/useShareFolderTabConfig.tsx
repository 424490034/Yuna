import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { ShareFolderKeys } from '../consts/tabs';
import { AllReducers } from '../../../reducers';
import { useDispatch, useSelector } from 'react-redux';
import { VideoInfoTakeResponse } from '../../../../../main/utils/nodeServer/server/fileTool/videoInfoTake';
import { BatchVideoInfoTakeResponse } from '../../../../../main/utils/nodeServer/server/fileTool/batchVideoInfoTake';
import { ShareFolderStoreProvider } from './useShareFolderStore';
import { DefIcon } from '../../../reducers/apps';

export type ShareFolderFileItem = VideoInfoTakeResponse;
export type ImageBasicsVideoFileItem = BatchVideoInfoTakeResponse;

type ShareFolderTabConfigProviderProps = {
  children: ReactNode;
};

type ShareFolderTabConfig = {
  shareFolderTabKey: ShareFolderKeys;
  nowFile?: ShareFolderFileItem;
  newFileList?: ImageBasicsVideoFileItem;
  onUpdateShareFolderKey: (tabKey: ShareFolderKeys) => void;
  wnapp: DefIcon;
};

const InitialShareFolderTabConfig: ShareFolderTabConfig = {
  shareFolderTabKey: ShareFolderKeys.TaskList,
  onUpdateShareFolderKey: () => '',
  wnapp: {} as DefIcon,
};

const ShareFolderTabConfigContext = React.createContext(
  InitialShareFolderTabConfig,
);

export const ShareFolderTabConfigProvider = ({
  children,
}: ShareFolderTabConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.shareFolder2);

  const dispatch = useDispatch();

  const handleInitStart = useCallback(
    async (filePath: string) => {
      // info 右键传入
      // eslint-disable-next-line no-console
      console.log('handleInitStart', filePath);
      // info 清除传参
      dispatch({
        type: 'SHARE_FOLDER',
        payload: 'restParams',
      });
    },
    [dispatch],
  );

  const [shareFolderTabKey, setShareFolderKey] = useState<ShareFolderKeys>(
    ShareFolderKeys.TaskList,
  );

  const handleUpdateShareFolderKey = useCallback((tabKey: ShareFolderKeys) => {
    setShareFolderKey(tabKey);
  }, []);

  useEffect(() => {
    if (wnapp.params && wnapp.params.filePath) {
      handleInitStart(wnapp.params?.filePath as string);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wnapp, wnapp.size, wnapp?.params]);

  return (
    <ShareFolderStoreProvider>
      <ShareFolderTabConfigContext.Provider
        value={{
          wnapp,
          shareFolderTabKey,
          onUpdateShareFolderKey: handleUpdateShareFolderKey,
        }}
      >
        {children}
      </ShareFolderTabConfigContext.Provider>
    </ShareFolderStoreProvider>
  );
};

export const useShareFolderTabConfigContext = () =>
  useContext(ShareFolderTabConfigContext);
