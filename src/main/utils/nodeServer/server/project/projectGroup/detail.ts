// info 查询项目集详情 handler（组信息 + 成员项目摘要）

import { LogicFuncProps } from '../../../router';
import { BasicsProjectGroup } from '../../../store/project/basicsProjectGroup';
import { ProjectGroupDetailResponse } from '../../../types/project/groupTypes';

type DetailProjectGroupProps = LogicFuncProps<
  ProjectGroupDetailResponse,
  { id: number }
>;

export default async function (requestData: DetailProjectGroupProps) {
  const {
    requestBody: { body },
  } = requestData;

  // info 透传组 id 到 store 层详情查询（内部清理孤儿成员）
  return await BasicsProjectGroup.detail(body.id);
}
