import {
  ProjectGroupModel,
  GroupMemberModel,
} from '../types/project/groupTypes';

describe('项目集类型', () => {
  it('ProjectGroupModel 结构完整', () => {
    const group: ProjectGroupModel = {
      id: 1,
      name: '电商业务',
      description: '前端+后端+网关',
      isTop: 0,
      createTime: 1725250000000,
      updateTime: 1725250000000,
    };
    expect(group.name).toBe('电商业务');
  });

  it('GroupMemberModel 含 remark/role/sort', () => {
    const member: GroupMemberModel = {
      id: 1,
      groupId: 1,
      projectId: 2,
      remark: '提供订单 API',
      role: 'backend',
      sort: 0,
    };
    expect(member.remark).toBe('提供订单 API');
    expect(member.role).toBe('backend');
  });
});
