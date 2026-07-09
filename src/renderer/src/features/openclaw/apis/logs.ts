/**
 * Logs API Hooks
 * 基于 useRequest 封装的日志相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 日志查询参数 */
interface LogsQueryParams {
  /* 行数限制 */
  lines?: number;
}

/* 日志查询响应 */
interface LogsQueryResponse {
  /* 日志内容 */
  content: string;
}

/* 日志目录响应 */
interface LogsDirResponse {
  /* 日志目录路径 */
  dir: string | null;
}

export type {
  LogsQueryParams,
  LogsQueryResponse,
  LogsDirResponse,
};

/* 查询日志（手动触发） */
export const useLogsQuery = () =>
  useRequest<LogsQueryResponse, LogsQueryParams>({
    url: NodeIPCServerUrl.OpenClawLogsQuery,
    method: 'post',
  }, { manual: true });

/* 获取日志目录（手动触发） */
export const useLogsDir = () =>
  useRequest<LogsDirResponse>({
    url: NodeIPCServerUrl.OpenClawLogsDir,
    method: 'get',
  }, { manual: true });
