import type { LogicFuncProps } from '../../../router';
import {
  getSharedMediaDownloader,
  type MediaMergeSegmentInfo,
  type MediaMergeSegmentsResponse,
} from '../../../../downloadBridge/mediaDownload';

/** 查询手动合并分片请求 */
export interface ListMediaMergeSegmentsRequest {
  /** 任务标识 */
  id: string;
}

/** 查询手动合并分片响应 */
export interface ListMediaMergeSegmentsResponse {
  /** 可选分片 */
  segments: MediaMergeSegmentInfo[];
}

/** 手动合并请求 */
export interface MergeMediaSegmentsRequest {
  /** 任务标识 */
  id: string;
  /** 按确认顺序排列的分片 */
  segments: string[];
  /** 输出文件名 */
  filename?: string;
}

/** 手动合并响应 */
export type MergeMediaSegmentsResponse = MediaMergeSegmentsResponse;

/** 任务标识最大长度 */
const MAX_TASK_ID_LENGTH = 128;

/** 分片数量上限 */
const MAX_MERGE_SEGMENTS = 1000;

/**
 * 读取并校验任务标识
 * @param value 原始值
 * @returns 任务标识
 */
const readTaskId = (value: unknown): string => {
  if (!value || typeof value !== 'string' || value.length > MAX_TASK_ID_LENGTH) {
    throw new Error('媒体任务标识不合法');
  }
  return value;
};

/**
 * 查询任务可手动合并的分片
 * @param props 路由参数
 * @returns 分片列表
 */
export const listMediaMergeSegments = async (
  props: LogicFuncProps<
    ListMediaMergeSegmentsRequest,
    ListMediaMergeSegmentsResponse
  >,
): Promise<ListMediaMergeSegmentsResponse> => {
  const id = readTaskId(props.requestBody.body?.id);
  const segments = await getSharedMediaDownloader().listMergeSegments(id);
  return { segments };
};

/**
 * 手动合并任务分片
 * @param props 路由参数
 * @returns 合并结果
 */
export const mergeMediaSegments = async (
  props: LogicFuncProps<MergeMediaSegmentsRequest, MergeMediaSegmentsResponse>,
): Promise<MergeMediaSegmentsResponse> => {
  const body = props.requestBody.body;
  const id = readTaskId(body?.id);
  const segments = body?.segments;
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error('请选择需要合并的分片');
  }
  if (
    segments.length > MAX_MERGE_SEGMENTS ||
    segments.some((item) => typeof item !== 'string' || !item.trim())
  ) {
    throw new Error('分片列表不合法');
  }
  const filename =
    typeof body?.filename === 'string' ? body.filename.trim() : undefined;
  return getSharedMediaDownloader().mergeSegments({
    id,
    segments,
    ...(filename ? { filename } : {}),
  });
};
