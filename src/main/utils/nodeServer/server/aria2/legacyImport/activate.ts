import type { LogicFuncProps } from '../../../router';
import { getLegacyImportService } from '../../../../aria2/legacyImport';
import { isRecord, readString } from './validation';

/** 激活请求 */
export interface LegacyActivateRequest {
  /** 任务 GID */
  taskId: string;
}

/** 激活响应 */
export interface LegacyActivateResponse {
  /** 任务 GID */
  taskId: string;
  /** 激活状态 */
  activation: 'inactive' | 'active';
}

type LegacyActivateProps = LogicFuncProps<
  LegacyActivateRequest,
  LegacyActivateResponse
>;

/**
 * 激活已导入任务
 * @param props 请求上下文
 * @returns 激活结果
 */
export default async function activateLegacyImport(
  props: LegacyActivateProps,
): Promise<LegacyActivateResponse> {
  const body: unknown = props.requestBody.body ?? {};
  if (!isRecord(body)) {
    throw new Error('legacyImport.errors.invalidPayload:body');
  }
  return getLegacyImportService().activate(
    readString(body.taskId, 'taskId'),
  );
}
