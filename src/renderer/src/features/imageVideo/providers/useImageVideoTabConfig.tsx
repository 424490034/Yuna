import React, {
  useContext,
  ReactNode,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { ImageAndVideoKeys } from '../consts/tabs';
import { AllReducers } from '../../../reducers';
import { useDispatch, useSelector } from 'react-redux';
import {
  useAssignVideoInfoTake,
  useBatchVideoInfoTake,
  useFileFolderVerify,
  useFileScan,
} from '../../../apis/fileTools';
import { SupportAllTypes } from '../consts/supportType';
import { VideoInfoTakeResponse } from '../../../../../main/utils/nodeServer/server/fileTool/videoInfoTake';
import { BatchVideoInfoTakeResponse } from '../../../../../main/utils/nodeServer/server/fileTool/batchVideoInfoTake';

export type ImageVideoFileItem = VideoInfoTakeResponse;
export type ImageBasicsVideoFileItem = BatchVideoInfoTakeResponse;

type ImageVideoTabConfigProviderProps = {
  children: ReactNode;
};

type ImageVideoTabConfig = {
  imageVideoTabKey: ImageAndVideoKeys;
  nowFile?: ImageVideoFileItem;
  newFileList?: ImageBasicsVideoFileItem;
  onUpdateImageVideoKey: (tabKey: ImageAndVideoKeys) => void;
  onLastFile: () => void;
  onNextFile: () => void;
  onReadAddress: (path: string) => void;
  onClearList: () => void;
};

const InitialImageVideoTabConfig: ImageVideoTabConfig = {
  imageVideoTabKey: ImageAndVideoKeys.Preview,
  onUpdateImageVideoKey: () => '',
  onLastFile: () => '',
  onNextFile: () => '',
  onReadAddress: () => '',
  onClearList: () => '',
};

const ImageVideoTabConfigContext = React.createContext(
  InitialImageVideoTabConfig
);

export const ImageVideoTabConfigProvider = ({
  children,
}: ImageVideoTabConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.imageAndVideo);

  const [, checkFileFetch] = useFileFolderVerify();

  const [, assignInfoFetch] = useAssignVideoInfoTake();

  const [, batchInfoFetch] = useBatchVideoInfoTake();

  const [, fileScanFetch] = useFileScan();

  const dispatch = useDispatch();

  const [nowFile, setNowFile] = useState<ImageVideoFileItem>();

  const [newFileList, setFileList] = useState<ImageBasicsVideoFileItem>();

  const handleNextFile = useCallback(async () => {
    if (!newFileList) {
      return;
    }
    const currentIndex = newFileList.findIndex(
      (item) => item.path === nowFile?.path
    );
    if (currentIndex === -1) throw new Error('当前路径未在数据中找到');
    const next = newFileList[(currentIndex + 1) % newFileList.length].path; // 下一个（循环）
    const { data: info } = await assignInfoFetch({
      data: {
        filePath: next,
      },
    });
    setNowFile(info);
  }, [assignInfoFetch, newFileList, nowFile?.path]);

  const handleLastFile = useCallback(async () => {
    if (!newFileList) {
      return;
    }
    const currentIndex = newFileList.findIndex(
      (item) => item.path === nowFile?.path
    );
    if (currentIndex === -1) throw new Error('当前路径未在数据中找到');
    const last =
      newFileList[(currentIndex - 1 + newFileList.length) % newFileList.length]
        .path; // 上一个（循环）
    const { data: info } = await assignInfoFetch({
      data: {
        filePath: last,
      },
    });
    setNowFile(info);
  }, [assignInfoFetch, newFileList, nowFile?.path]);

  const handleReadAddress = useCallback(
    async (filePath: string) => {
      // info 检查传入为文件还是文件夹
      const { data: isFile } = await checkFileFetch({
        data: {
          type: 'file',
          folderPath: filePath,
        },
      });
      // info获取目录下支持的格式文件
      const { data } = await fileScanFetch({
        data: {
          fileType: SupportAllTypes.join(','),
          folderPath: filePath,
        },
      });
      // info 没有数据 停止执行
      if (data.files.length === 0) {
        return;
      }
      // info 获取默认数据
      const { data: info } = await assignInfoFetch({
        data: {
          filePath: isFile.result ? filePath : data.files[0],
        },
      });

      setNowFile(info);
      // info 批量获取
      batchInfoFetch({
        data: {
          filePaths: data.files,
        },
      }).then(({ data }) => {
        setFileList(data);
      });
    },
    [assignInfoFetch, batchInfoFetch, checkFileFetch, fileScanFetch]
  );

  const handleClear = useCallback(() => {
    setNowFile(undefined);

    setFileList([]);
  }, []);

  const handleInitStart = useCallback(
    async (filePath: string) => {
      await handleReadAddress(filePath);
      // info 清除传参
      dispatch({
        type: 'IMAGE_AND_VIDEO',
        payload: 'restParams',
      });
    },
    [dispatch, handleReadAddress]
  );

  const [imageVideoTabKey, setImageVideoKey] = useState<ImageAndVideoKeys>(
    ImageAndVideoKeys.Preview
  );

  const handleUpdateImageVideoKey = useCallback((tabKey: ImageAndVideoKeys) => {
    setImageVideoKey(tabKey);
  }, []);

  useEffect(() => {
    if (wnapp.params && wnapp.params.filePath && !nowFile) {
      handleInitStart(wnapp.params?.filePath as string);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wnapp, wnapp.size, wnapp?.params]);

  return (
    <ImageVideoTabConfigContext.Provider
      value={{
        nowFile,
        newFileList,
        imageVideoTabKey,
        onUpdateImageVideoKey: handleUpdateImageVideoKey,
        onLastFile: handleLastFile,
        onNextFile: handleNextFile,
        onReadAddress: handleReadAddress,
        onClearList: handleClear,
      }}
    >
      {children}
    </ImageVideoTabConfigContext.Provider>
  );
};

export const useImageVideoTabConfigContext = () =>
  useContext(ImageVideoTabConfigContext);
