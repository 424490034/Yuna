import { LogicFuncProps } from '../../../router';
import type {
  CancelBtStorageOperationRequest,
  CancelBtStorageOperationResponse,
} from '../../../../aria2/types/btStorage';
import { cancelBtStorageRuntime } from '../../../../aria2/storage/btStorageRuntime';

type CancelBtStorageOperationProps = LogicFuncProps<
  CancelBtStorageOperationRequest,
  CancelBtStorageOperationResponse
>;

/**
 * 取消 BT 存储操作
 * 仅运行中的操作会被取消，已结束操作保持幂等
 */
export default async function cancelBtStorageOperation({
  requestBody,
}: CancelBtStorageOperationProps): Promise<CancelBtStorageOperationResponse> {
  const { operationId } = requestBody.body;
  if (!operationId) {
    throw new Error('操作标识不能为空');
  }
  return cancelBtStorageRuntime(operationId);
}
