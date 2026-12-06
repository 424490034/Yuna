/**
 * 原生 diff/token 调用面：渲染侧统一经 nodeServer POST 访问原生能力。
 *
 * 原生不可用时返回 success:false，由调用方回退本地 jsdiff / gpt-tokenizer。
 */

import { NodeIPCServerUrl } from '../consts/request';
import { useRequest } from '../hooks/useRequest';
import type {
  DiffChange,
  DiffEncodingName,
  DiffRun,
  IdeNativeErrorCode,
} from '../../../main/utils/aiRuntime/native/nativeTypes';

/** 双文本请求 */
export interface NativeDiffTextRequest {
  oldText: string;
  newText: string;
}

/** 有界行 run 请求 */
export interface NativeLineRunsWithinRequest extends NativeDiffTextRequest {
  maxEdits: number;
}

/** token 计数请求 */
export interface NativeCountTokensRequest {
  input: string | string[];
  encoding?: DiffEncodingName;
}

/** 结构化失败 */
export interface NativeFailureResponse {
  success: false;
  code: IdeNativeErrorCode;
  message: string;
}

/** diff 列表响应 */
export type NativeDiffChangeResponse =
  | { success: true; result: DiffChange[] }
  | NativeFailureResponse;

/** 行 run 响应 */
export type NativeDiffRunResponse =
  | { success: true; result: DiffRun[] | null }
  | NativeFailureResponse;

/** token 计数响应 */
export type NativeCountTokensResponse =
  | { success: true; tokens: number }
  | NativeFailureResponse;

/** 行级 diff */
export const useDiffLines = () =>
  useRequest<NativeDiffChangeResponse, NativeDiffTextRequest>(
    { url: NodeIPCServerUrl.IdeNativesDiffLines, method: 'post' },
    { manual: true },
  );

/** 词级 diff */
export const useDiffWords = () =>
  useRequest<NativeDiffChangeResponse, NativeDiffTextRequest>(
    { url: NodeIPCServerUrl.IdeNativesDiffWords, method: 'post' },
    { manual: true },
  );

/** 行 run */
export const useDiffLineRuns = () =>
  useRequest<NativeDiffRunResponse, NativeDiffTextRequest>(
    { url: NodeIPCServerUrl.IdeNativesDiffLineRuns, method: 'post' },
    { manual: true },
  );

/** 有界行 run */
export const useDiffLineRunsWithin = () =>
  useRequest<NativeDiffRunResponse, NativeLineRunsWithinRequest>(
    { url: NodeIPCServerUrl.IdeNativesDiffLineRunsWithin, method: 'post' },
    { manual: true },
  );

/** token 计数 */
export const useCountTokens = () =>
  useRequest<NativeCountTokensResponse, NativeCountTokensRequest>(
    { url: NodeIPCServerUrl.IdeNativesCountTokens, method: 'post' },
    { manual: true },
  );
