import { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import type {
  StartBtStorageRequest,
  StartBtStorageResponse,
} from '../../../../aria2/types/btStorage';
import { startBtStorageRuntime } from '../../../../aria2/storage/btStorageRuntime';

type ChangeBtStorageProps = LogicFuncProps<
  StartBtStorageRequest,
  StartBtStorageResponse
>;

/**
 * 开始 BT 存储操作
 * 立即返回操作标识，前端通过操作查询接口获取进度
 */
export default async function changeBtStorage({
  requestBody,
}: ChangeBtStorageProps): Promise<StartBtStorageResponse> {
  const { gid, mode, directory, name, resume } = requestBody.body;
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }
  if (!['move', 'locate', 'recheck'].includes(mode)) {
    throw new Error('不支持的存储操作');
  }
  if (mode !== 'recheck' && !directory) {
    throw new Error('缺少目标目录');
  }
  aria2Logger.info('[Aria2-Server] 开始 BT 存储操作:', {
    gid,
    mode,
    directory,
    name,
    resume,
  });
  return startBtStorageRuntime({
    gid,
    mode,
    directory,
    name,
    resume,
  });
}
