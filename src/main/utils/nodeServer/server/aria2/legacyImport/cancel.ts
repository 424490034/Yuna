import type { LogicFuncProps } from '../../../router';
import {
  getLegacyImportService,
  type LegacyImportReport,
} from '../../../../aria2/legacyImport';
import { isRecord, readString } from './validation';

/** 取消迁移请求 */
export interface LegacyCancelRequest {
  /** 运行标识 */
  runId: string;
}

/** 取消迁移响应 */
export type LegacyCancelResponse = LegacyImportReport;

type LegacyCancelProps = LogicFuncProps<
  LegacyCancelRequest,
  LegacyCancelResponse
>;

/**
 * 请求取消迁移
 * @param props 请求上下文
 * @returns 当前报告
 */
export default async function cancelLegacyImport(
  props: LegacyCancelProps,
): Promise<LegacyCancelResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  return getLegacyImportService().cancel(readString(body.runId, 'runId'));
}
