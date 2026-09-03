// info 删除项目集 handler（仅解除绑定，不删除成员项目）

import { LogicFuncProps } from '../../../router';
import { BasicsProjectGroup } from '../../../store/project/basicsProjectGroup';

type DelProjectGroupProps = LogicFuncProps<{ ok: boolean }, { id: number }>;

export default async function (requestData: DelProjectGroupProps) {
  const {
    requestBody: { body },
  } = requestData;

  // info 透传组 id 到 store 层删除（级联清空成员绑定）
  await BasicsProjectGroup.remove(body.id);
  return { ok: true };
}
