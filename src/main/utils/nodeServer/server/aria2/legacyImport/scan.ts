import type { LogicFuncProps } from '../../../router';
import {
  getLegacyImportService,
  type LegacyImportPreview,
} from '../../../../aria2/legacyImport';
import { isRecord, readString } from './validation';

/** 扫描请求 */
export interface LegacyScanRequest {
  /** 来源句柄 */
  sourceHandle: string;
}

/** 扫描响应 */
export type LegacyScanResponse = LegacyImportPreview;

type LegacyScanProps = LogicFuncProps<LegacyScanRequest, LegacyScanResponse>;

/**
 * 扫描来源生成预览
 * @param props 请求上下文
 * @returns 迁移预览
 */
export default async function scanLegacyImport(
  props: LegacyScanProps,
): Promise<LegacyScanResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  return getLegacyImportService().scan(
    readString(body.sourceHandle, 'sourceHandle'),
  );
}
