// info 创建项目集 handler（含 projectId 批量存在性校验）

import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';
import { BasicsProjectGroup } from '../../../store/project/basicsProjectGroup';
import { CreateProjectGroupRequest, GroupMemberInput } from '../../../types/project/groupTypes';

type CreateProjectGroupProps = LogicFuncProps<
  { id: number },
  CreateProjectGroupRequest
>;

export default async function (requestData: CreateProjectGroupProps) {
  const {
    requestBody: { body },
  } = requestData;

  // info 批量校验成员 projectId 真实存在
  const memberProjectIds = (body.members ?? []).map(
    (member: GroupMemberInput) => member.projectId,
  );
  if (memberProjectIds.length) {
    const existRows = await BasicsProject.querySql<{ id: number }>({
      name: 'PROJECTMANAGESTORE',
      where: ['id', 'IN', memberProjectIds],
      page: 1,
      pageSize: 10000,
    });
    const existIds = new Set(existRows.list.map((row) => row.id));
    const missing = memberProjectIds.filter(
      (id: number) => !existIds.has(id),
    );
    if (missing.length) {
      throw new Error(`项目不存在: id=${missing.join(',')}`);
    }
  }

  // info 创建项目集并返回组 id
  const groupId = await BasicsProjectGroup.add(body);
  return { id: groupId };
}
