import { LogicFuncProps } from '../../router';
import { getTaskbarInfo } from '../../../native/taskbar';
import type { TaskbarInfo } from '../../../native/taskbar';

export type TaskbarInfoReq = { displayId?: number };
export type TaskbarInfoResp = TaskbarInfo;

type Props = LogicFuncProps<TaskbarInfoReq, TaskbarInfoResp>;

export default async function (props: Props): Promise<TaskbarInfoResp> {
  const bodyId = props?.requestBody?.body?.displayId;
  return getTaskbarInfo(bodyId);
}
