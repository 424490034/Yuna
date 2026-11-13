import type { LogicFuncProps } from '../../../router';
import {
  getLegacyImportService,
  type LegacyImportSource,
} from '../../../../aria2/legacyImport';
import { isRecord, readString } from './validation';

/** 添加来源请求 */
export interface LegacyAddSourceRequest {
  /** 来源目录 */
  dataPath: string;
}

/** 添加来源响应 */
export type LegacyAddSourceResponse = LegacyImportSource;

type LegacyAddSourceProps = LogicFuncProps<
  LegacyAddSourceRequest,
  LegacyAddSourceResponse
>;

/**
 * 添加并授权旧版 profile 来源
 * @param props 请求上下文
 * @returns 来源信息
 */
export default async function addLegacyImportSource(
  props: LegacyAddSourceProps,
): Promise<LegacyAddSourceResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  return getLegacyImportService().addSource(
    readString(body.dataPath, 'dataPath'),
  );
}
