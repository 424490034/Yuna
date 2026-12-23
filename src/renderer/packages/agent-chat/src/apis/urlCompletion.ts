// info internal-URL 补全 API hooks（nodeServer POST 通道）
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { UrlCompletionCandidate } from '../utils/composerUrlToken';

// info schemes 操作响应
export interface UrlCompletionSchemesResult {
  // info 是否成功
  ok?: boolean;
  // info 可补全 scheme 列表
  schemes?: string[];
}

// info complete 操作请求体
export interface UrlCompletionCompleteBody {
  // info 操作名
  op: 'complete';
  // info 目标 scheme
  scheme: string;
  // info 查询串
  query: string;
  // info 调用会话线程 id
  threadId?: string;
}

// info complete 操作响应
export interface UrlCompletionCompleteResult {
  // info 是否成功
  ok?: boolean;
  // info 候选列表
  items?: UrlCompletionCandidate[];
}

// info 拉取可补全 scheme 列表（手动触发：菜单打开时）
export const useUrlCompletionSchemes = () =>
  useRequest<UrlCompletionSchemesResult, { op: 'schemes' }>(
    { url: NodeIPCServerUrl.IdeUrlCompletionRpc, method: 'post', data: { op: 'schemes' } },
    { manual: true },
  );

// info 拉取单 scheme 候选（手动触发：键入防抖后）
export const useUrlCompletions = () =>
  useRequest<UrlCompletionCompleteResult, UrlCompletionCompleteBody>(
    { url: NodeIPCServerUrl.IdeUrlCompletionRpc, method: 'post', data: { op: 'complete', scheme: '', query: '' } },
    { manual: true },
  );
