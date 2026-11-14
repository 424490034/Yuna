import { LogicFuncProps } from '../../../router';
import type {
  BtStorageOperationSnapshot,
  GetBtStorageOperationRequest,
  GetBtStorageOperationResponse,
} from '../../../../aria2/types/btStorage';
import { getBtStorageRuntime } from '../../../../aria2/storage/btStorageRuntime';

type GetBtStorageOperationProps = LogicFuncProps<
  GetBtStorageOperationRequest,
  GetBtStorageOperationResponse
>;

/**
 * 查询 BT 存储操作进度
 * 操作不存在时抛出错误，避免前端无限轮询
 */
export default async function getBtStorageOperation({
  requestBody,
}: GetBtStorageOperationProps): Promise<BtStorageOperationSnapshot> {
  const { operationId } = requestBody.body;
  if (!operationId) {
    throw new Error('操作标识不能为空');
  }
  const snapshot = getBtStorageRuntime(operationId);
  if (!snapshot) {
    throw new Error('存储操作不存在或已结束');
  }
  return snapshot;
}
