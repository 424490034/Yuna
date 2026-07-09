import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { DownloadFilesKeys } from '../consts/tabs';
import { AllReducers } from '../../../reducers';
import { useDispatch, useSelector } from 'react-redux';
import { VideoInfoTakeResponse } from '../../../../../main/utils/nodeServer/server/fileTool/videoInfoTake';
import { BatchVideoInfoTakeResponse } from '../../../../../main/utils/nodeServer/server/fileTool/batchVideoInfoTake';
import { DefIcon } from '../../../reducers/apps';

export type DownloadFilesFileItem = VideoInfoTakeResponse;
export type ImageBasicsVideoFileItem = BatchVideoInfoTakeResponse;

type DownloadFilesTabConfigProviderProps = {
  children: ReactNode;
};

type DownloadFilesTabConfig = {
  wnapp: DefIcon;
  downloadFilesTabKey: DownloadFilesKeys;
  nowFile?: DownloadFilesFileItem;
  newFileList?: ImageBasicsVideoFileItem;
  onUpdateDownloadFilesKey: (tabKey: DownloadFilesKeys) => void;
};

const InitialDownloadFilesTabConfig: DownloadFilesTabConfig = {
  downloadFilesTabKey: DownloadFilesKeys.TaskList,
  onUpdateDownloadFilesKey: () => '',
  wnapp: {} as DefIcon,
};

const DownloadFilesTabConfigContext = React.createContext(
  InitialDownloadFilesTabConfig,
);

export const DownloadFilesTabConfigProvider = ({
  children,
}: DownloadFilesTabConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadFlat);

  const dispatch = useDispatch();

  const handleInitStart = useCallback(
    async (filePath: string) => {
      // info 右键传入
      // eslint-disable-next-line no-console
      console.log('handleInitStart', filePath);
      // info 清除传参
      dispatch({
        type: 'IMAGE_AND_VIDEO',
        payload: 'restParams',
      });
    },
    [dispatch],
  );

  const [downloadFilesTabKey, setDownloadFilesKey] =
    useState<DownloadFilesKeys>(DownloadFilesKeys.TaskList);

  const handleUpdateDownloadFilesKey = useCallback(
    (tabKey: DownloadFilesKeys) => {
      setDownloadFilesKey(tabKey);
    },
    [],
  );

  useEffect(() => {
    if (wnapp.params && wnapp.params.filePath) {
      handleInitStart(wnapp.params?.filePath as string);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wnapp, wnapp.size, wnapp?.params]);

  return (
    <DownloadFilesTabConfigContext.Provider
      value={{
        wnapp,
        downloadFilesTabKey,
        onUpdateDownloadFilesKey: handleUpdateDownloadFilesKey,
      }}
    >
      {children}
    </DownloadFilesTabConfigContext.Provider>
  );
};

export const useDownloadFilesTabConfigContext = () =>
  useContext(DownloadFilesTabConfigContext);
