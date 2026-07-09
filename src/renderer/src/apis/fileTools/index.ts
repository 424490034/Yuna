import {
  BatchVideoInfoTakeRequest,
  BatchVideoInfoTakeResponse,
} from '../../../../main/utils/nodeServer/server/fileTool/batchVideoInfoTake';
import {
  FileScanRequest,
  FileScanResponse,
} from '../../../../main/utils/nodeServer/server/fileTool/fileScan';
import {
  FolderVerifyRequest,
  FolderVerifyResponse,
} from '../../../../main/utils/nodeServer/server/fileTool/folderVerify';
import {
  ImageFormatRequest,
  ImageFormatResponse,
} from '../../../../main/utils/nodeServer/server/fileTool/imageFormat';
import {
  VideoInfoTakeRequest,
  VideoInfoTakeResponse,
} from '../../../../main/utils/nodeServer/server/fileTool/videoInfoTake';
import { NodeIPCServerUrl } from '../../consts/request';
import { usePageRequest } from '../../hooks/usePageRequest';
import { useRequest } from '../../hooks/useRequest';
import {
  FileToolChineseHolidaysRequest,
  FileToolChineseHolidaysResponse,
} from '../../types/chineseHolidays';

// info 节假日获取（开源版本需自行部署后端服务，接口约定见 types/chineseHolidays）
export const useHolidays = () =>
  useRequest<FileToolChineseHolidaysResponse, FileToolChineseHolidaysRequest>(
    {
      url: '/api/chineseHolidays',
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 文件夹指定后缀扫描
export const useFileScan = () =>
  useRequest<FileScanResponse, FileScanRequest>(
    {
      url: NodeIPCServerUrl.FileToolFileScan,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 检查文件是否存在或为文件|文件夹
export const useFileFolderVerify = () =>
  useRequest<FolderVerifyResponse, FolderVerifyRequest>(
    {
      url: NodeIPCServerUrl.FileToolFolderVerify,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 图片转换
export const useFileImageFormat = () =>
  useRequest<ImageFormatResponse, ImageFormatRequest>(
    {
      url: NodeIPCServerUrl.FileToolImageFormat,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 指定单个视频/音频/图片详情获取
export const useAssignVideoInfoTake = () =>
  useRequest<VideoInfoTakeResponse, VideoInfoTakeRequest>(
    {
      url: NodeIPCServerUrl.FileToolVideoInfoTake,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 批量获得视频/音频/图片详情获取
export const useBatchVideoInfoTake = () =>
  usePageRequest<BatchVideoInfoTakeResponse, BatchVideoInfoTakeRequest>(
    {
      url: NodeIPCServerUrl.FileToolBatchVideoInfoTake,
      method: 'post',
    },
    {
      manual: true,
    }
  );
