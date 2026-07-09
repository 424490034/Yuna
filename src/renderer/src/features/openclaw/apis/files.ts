/**
 * Files API Hooks
 * 基于 useRequest 封装的文件操作相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 暂存文件结果 */
interface StagedFileResponse {
  /* 暂存 ID */
  id: string;
  /* 文件名 */
  fileName: string;
  /* MIME 类型 */
  mimeType: string;
  /* 文件大小 */
  fileSize: number;
  /* 暂存路径 */
  stagedPath: string;
  /* 图片预览 */
  preview: string | null;
}

/* 暂存文件路径参数 */
interface StagePathsParams {
  /* 文件路径列表 */
  filePaths: string[];
}

/* 暂存文件路径响应 */
type StagePathsResponse = StagedFileResponse[];

/* 暂存 Buffer 参数 */
interface StageBufferParams {
  /* 文件名 */
  fileName: string;
  /* MIME 类型 */
  mimeType: string;
  /* Buffer 数据 */
  base64: string;
}

/* 暂存 Buffer 响应 */
type StageBufferResponse = StagedFileResponse;

/* 缩略图请求项 */
interface ThumbnailRequestItem {
  /* 本地文件路径 */
  filePath?: string;
  /* Gateway 媒体地址 */
  gatewayUrl?: string;
  /* MIME 类型 */
  mimeType: string;
}

/* 缩略图参数 */
interface ThumbnailsParams {
  /* 文件路径列表 */
  paths: ThumbnailRequestItem[];
}

/* 缩略图错误响应 */
interface ThumbnailsErrorResponse {
  /* 是否成功 */
  success: false;
  /* 错误信息 */
  error: string;
}

/* 缩略图响应 */
type ThumbnailsSuccessResponse = Record<string, { preview: string | null; fileSize: number }>;

/* 缩略图响应 */
type ThumbnailsResponse = ThumbnailsSuccessResponse | ThumbnailsErrorResponse;

export type {
  StagePathsParams,
  StagePathsResponse,
  StageBufferParams,
  StageBufferResponse,
  ThumbnailsParams,
  ThumbnailsResponse,
};

/* 暂存文件路径（手动触发） */
export const useFilesStagePaths = () =>
  useRequest<StagePathsResponse, StagePathsParams>({
    url: NodeIPCServerUrl.OpenClawFilesStagePaths,
    method: 'post',
  }, { manual: true });

/* 暂存 Buffer（手动触发） */
export const useFilesStageBuffer = () =>
  useRequest<StageBufferResponse, StageBufferParams>({
    url: NodeIPCServerUrl.OpenClawFilesStageBuffer,
    method: 'post',
  }, { manual: true });

/* 获取文件缩略图（手动触发） */
export const useFilesThumbnails = () =>
  useRequest<ThumbnailsResponse, ThumbnailsParams>({
    url: NodeIPCServerUrl.OpenClawFilesThumbnails,
    method: 'post',
  }, { manual: true });

/* 保存图片（手动触发） */
export const useFilesSaveImage = () =>
  useRequest<void, { path: string; data: string }>({
    url: NodeIPCServerUrl.OpenClawFilesSaveImage,
    method: 'post',
  }, { manual: true });
