import type { LogicFuncProps } from '../../../router';
import {
  getLegacyImportService,
  type LegacyImportReport,
} from '../../../../aria2/legacyImport';
import { isRecord, readString, readStringArray } from './validation';

/** 提交迁移请求 */
export interface LegacyCommitRequest {
  /** 预览标识 */
  previewId: string;
  /** 选中条目 */
  itemIds: string[];
}

/** 提交迁移响应 */
export type LegacyCommitResponse = LegacyImportReport;

type LegacyCommitProps = LogicFuncProps<
  LegacyCommitRequest,
  LegacyCommitResponse
>;

/**
 * 提交迁移
 * @param props 请求上下文
 * @returns 初始报告
 */
export default async function commitLegacyImport(
  props: LegacyCommitProps,
): Promise<LegacyCommitResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  return getLegacyImportService().commit({
    previewId: readString(body.previewId, 'previewId'),
    itemIds: readStringArray(body.itemIds, 'itemIds'),
  });
}
