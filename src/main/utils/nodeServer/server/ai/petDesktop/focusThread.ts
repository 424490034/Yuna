import { LogicFuncProps } from '../../../router';
import { focusIdeThread } from '../../../../petDesktop/petFocusThread';
import type { PetFocusThreadResult } from '../../../../petDesktop/petFocusThread';

type PetDesktopFocusThreadProps = LogicFuncProps<
  PetFocusThreadResult,
  { threadId: string }
>;

/** 桌宠点击气泡跳转 ide 会话（聚焦 ide 宿主窗口并广播目标线程） */
export default async (requestData: PetDesktopFocusThreadProps) => {
  const {
    requestBody: { body },
  } = requestData;
  return focusIdeThread(body?.threadId ?? '');
};
