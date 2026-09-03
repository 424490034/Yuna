// info 项目集置顶/取消置顶 handler（独立接口，避免 edit 全量覆盖误清成员）

import { LogicFuncProps } from '../../../router';
import { BasicsProjectGroup } from '../../../store/project/basicsProjectGroup';
import { TopProjectGroupRequest } from '../../../types/project/groupTypes';

type TopProjectGroupProps = LogicFuncProps<
  { ok: boolean },
  TopProjectGroupRequest
>;

export default async function (requestData: TopProjectGroupProps) {
  const {
    requestBody: { body },
  } = requestData;

  // info 入参校验：id 必填、isTop 仅允许 0/1
  if (!body?.id) {
    throw new Error('项目集 id 不能为空');
  }
  if (body.isTop !== 0 && body.isTop !== 1) {
    throw new Error('isTop 仅允许 0 或 1');
  }

  // info 透传 store 层更新置顶标记
  await BasicsProjectGroup.setTop(body.id, body.isTop);
  return { ok: true };
}
