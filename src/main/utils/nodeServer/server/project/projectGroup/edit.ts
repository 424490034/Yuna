// info 编辑项目集 handler（基本信息 + members 全量覆盖，含 projectId 存在性校验）

import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';
import { BasicsProjectGroup } from '../../../store/project/basicsProjectGroup';
import { EditProjectGroupRequest, GroupMemberInput } from '../../../types/project/groupTypes';

type EditProjectGroupProps = LogicFuncProps<
  { ok: boolean },
  EditProjectGroupRequest
>;

export default async function (requestData: EditProjectGroupProps) {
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

  // info 编辑项目集（store 内校验组存在性 + 全量覆盖成员）
  await BasicsProjectGroup.edit(body);
  return { ok: true };
}
