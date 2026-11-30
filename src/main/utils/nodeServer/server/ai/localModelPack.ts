// info 本地模型整合包端点
// info 提供状态查询、目录导入与清除，导入成功前不修改当前挂载

import type {
  LocalModelPackClearResult,
  LocalModelPackImportResult,
  LocalModelPackStatus,
} from '../../../../../shared/ide/localModelPack';
import {
  clearLocalModelPack,
  getLocalModelPackStatus,
  importLocalModelPack,
} from '../../../aiRuntime/inference/localModelPack';

/** 导入请求体 */
interface ImportPackBody {
  /** 用户选择的整合包根目录 */
  dir?: unknown;
}

/** 导入请求 */
interface ImportPackRequest {
  /** 请求体 */
  requestBody: { body: ImportPackBody };
}

/** 查询整合包状态 */
export async function packStatus(): Promise<LocalModelPackStatus> {
  return getLocalModelPackStatus();
}

/** 导入整合包 */
export async function packImport(request: ImportPackRequest): Promise<LocalModelPackImportResult> {
  const dir = request.requestBody.body?.dir;
  return importLocalModelPack(typeof dir === 'string' ? dir : '');
}

/** 清除整合包 */
export async function packClear(): Promise<LocalModelPackClearResult> {
  return clearLocalModelPack();
}
