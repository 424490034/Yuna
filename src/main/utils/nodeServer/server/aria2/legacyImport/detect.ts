import type { LogicFuncProps } from '../../../router';
import {
  getLegacyImportService,
  type LegacyDetectResult,
} from '../../../../aria2/legacyImport';
import { isRecord, readString, readStringArray } from './validation';

/** 来源识别请求 */
export interface LegacyDetectRequest {
  /** 候选路径 */
  paths?: string[];
  /** 单个候选路径 */
  dataPath?: string;
}

/** 来源识别响应 */
export type LegacyDetectResponse = LegacyDetectResult;

type LegacyDetectProps = LogicFuncProps<
  LegacyDetectRequest,
  LegacyDetectResponse
>;

/**
 * 识别旧版 profile 来源
 * @param props 请求上下文
 * @returns 识别结果
 */
export default async function detectLegacyImport(
  props: LegacyDetectProps,
): Promise<LegacyDetectResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  const paths = body.paths
    ? readStringArray(body.paths, 'paths')
    : body.dataPath
      ? [readString(body.dataPath, 'dataPath')]
      : undefined;
  return getLegacyImportService().detect(paths);
}
