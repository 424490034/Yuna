import { LogicFuncProps } from '../../router';
import { setTaskbarAutoHide } from '../../../native/taskbar';
import type { TaskbarAutoHideResult } from '../../../native/taskbar';

export type TaskbarSetAutoHideReq = { enable: boolean };
export type TaskbarSetAutoHideResp = TaskbarAutoHideResult;

type Props = LogicFuncProps<TaskbarSetAutoHideReq, TaskbarSetAutoHideResp>;

export default async function (props: Props): Promise<TaskbarSetAutoHideResp> {
  const enable = !!props?.requestBody?.body?.enable;
  return setTaskbarAutoHide(enable);
}
