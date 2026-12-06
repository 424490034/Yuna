/**
 * ide-natives 原生 diff/token 路由处理器。
 *
 * 渲染侧经 POST 调用；原生不可用时返回结构化失败，由调用方回退本地实现。
 */

import type { LogicFuncProps } from '../../router';
import { NodeIPCServerUrl } from '../../consts/router';
import {
  diffLineRuns,
  diffLineRunsWithin,
  diffLines,
  diffWords,
} from '../../../aiRuntime/native/nativeDiffCore';
import { countTokens } from '../../../aiRuntime/native/nativeTokenCore';
import {
  IdeNativesError,
  type DiffChange,
  type DiffEncodingName,
  type DiffRun,
  type IdeNativeErrorCode,
} from '../../../aiRuntime/native/nativeTypes';

/** 双文本入参 */
interface DiffTextBody {
  oldText: string;
  newText: string;
}

/** 有界行 run 入参 */
interface LineRunsWithinBody extends DiffTextBody {
  maxEdits: number;
}

/** token 计数入参 */
interface CountTokensBody {
  input: string | string[];
  encoding?: DiffEncodingName;
}

/** 结构化失败 */
interface NativeFailure {
  success: false;
  code: IdeNativeErrorCode;
  message: string;
}

/** diff 列表成功响应 */
interface DiffListSuccess<T> {
  success: true;
  result: T;
}

/** 行 run 允许 null（超编辑上限） */
interface DiffRunSuccess {
  success: true;
  result: DiffRun[] | null;
}

/** token 计数成功响应 */
interface CountTokensSuccess {
  success: true;
  tokens: number;
}

/** 统一错误转换 */
function toFailure(error: unknown): NativeFailure {
  if (error instanceof IdeNativesError) {
    return { success: false, code: error.code, message: error.message };
  }
  return {
    success: false,
    code: 'NativeError',
    message: error instanceof Error ? error.message : String(error),
  };
}

/** 校验双文本入参 */
function requireDiffBody(body: DiffTextBody | undefined): string | null {
  if (!body || typeof body.oldText !== 'string' || typeof body.newText !== 'string') {
    return 'oldText/newText 必须为字符串';
  }
  return null;
}

/** 行级 diff */
export async function diffLinesHandler({
  requestBody,
}: LogicFuncProps<DiffTextBody, unknown>): Promise<DiffListSuccess<DiffChange[]> | NativeFailure> {
  const body = requestBody.body;
  const invalid = requireDiffBody(body);
  if (invalid) return { success: false, code: 'BadRequest', message: invalid };
  try {
    return { success: true, result: diffLines(body.oldText, body.newText) };
  } catch (error) {
    return toFailure(error);
  }
}

/** 词级 diff */
export async function diffWordsHandler({
  requestBody,
}: LogicFuncProps<DiffTextBody, unknown>): Promise<DiffListSuccess<DiffChange[]> | NativeFailure> {
  const body = requestBody.body;
  const invalid = requireDiffBody(body);
  if (invalid) return { success: false, code: 'BadRequest', message: invalid };
  try {
    return { success: true, result: diffWords(body.oldText, body.newText) };
  } catch (error) {
    return toFailure(error);
  }
}

/** 行 run */
export async function diffLineRunsHandler({
  requestBody,
}: LogicFuncProps<DiffTextBody, unknown>): Promise<DiffListSuccess<DiffRun[]> | NativeFailure> {
  const body = requestBody.body;
  const invalid = requireDiffBody(body);
  if (invalid) return { success: false, code: 'BadRequest', message: invalid };
  try {
    return { success: true, result: diffLineRuns(body.oldText, body.newText) };
  } catch (error) {
    return toFailure(error);
  }
}

/** 有界行 run */
export async function diffLineRunsWithinHandler({
  requestBody,
}: LogicFuncProps<LineRunsWithinBody, unknown>): Promise<DiffRunSuccess | NativeFailure> {
  const body = requestBody.body;
  const invalid = requireDiffBody(body);
  if (invalid) return { success: false, code: 'BadRequest', message: invalid };
  try {
    return { success: true, result: diffLineRunsWithin(body.oldText, body.newText, body.maxEdits) };
  } catch (error) {
    return toFailure(error);
  }
}

/** token 计数 */
export async function countTokensHandler({
  requestBody,
}: LogicFuncProps<CountTokensBody, unknown>): Promise<CountTokensSuccess | NativeFailure> {
  const body = requestBody.body;
  try {
    return { success: true, tokens: countTokens(body.input, body.encoding) };
  } catch (error) {
    return toFailure(error);
  }
}

/** 路由表 */
export default {
  [NodeIPCServerUrl.IdeNativesDiffLines]: diffLinesHandler,
  [NodeIPCServerUrl.IdeNativesDiffWords]: diffWordsHandler,
  [NodeIPCServerUrl.IdeNativesDiffLineRuns]: diffLineRunsHandler,
  [NodeIPCServerUrl.IdeNativesDiffLineRunsWithin]: diffLineRunsWithinHandler,
  [NodeIPCServerUrl.IdeNativesCountTokens]: countTokensHandler,
};
