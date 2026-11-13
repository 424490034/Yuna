import type { LogicFuncProps } from '../../../router';
import {
  getLegacyImportService,
  type LegacyImportReport,
} from '../../../../aria2/legacyImport';
import { isRecord, readString } from './validation';

/** 报告请求 */
export interface LegacyReportRequest {
  /** 运行标识 */
  runId: string;
}

/** 报告响应 */
export type LegacyReportResponse = LegacyImportReport;

type LegacyReportProps = LogicFuncProps<
  LegacyReportRequest,
  LegacyReportResponse
>;

/**
 * 查询迁移报告
 * @param props 请求上下文
 * @returns 迁移报告
 */
export default async function reportLegacyImport(
  props: LegacyReportProps,
): Promise<LegacyReportResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  return getLegacyImportService().getRun(readString(body.runId, 'runId'));
}
