// info 项目集存储层（project_group 主表 + project_group_member 关联表）
// info 与 basicsProject 的 knex 模式一致：registerSqlCreate 注册建表，事务包裹写操作

import { StoreStorageKey } from '../../../../consts';
import {
  CreateProjectGroupRequest,
  EditProjectGroupRequest,
  GroupMemberInput,
  ProjectGroupDetailMember,
  ProjectGroupDetailResponse,
  ProjectGroupListItem,
  ProjectGroupModel,
  QueryProjectGroupRequest,
  QueryProjectGroupResponse,
} from '../../types/project/groupTypes';
import { BasicsModel } from '../basicsModel';

// info 建表列定义中的表名常量
const GROUP_TABLE = StoreStorageKey.ProjectGroupStore;
const MEMBER_TABLE = StoreStorageKey.ProjectGroupMemberStore;

class BasicsProjectGroupClass extends BasicsModel {
  constructor() {
    super();
    // info 注册建表回调（KnexDatabase.create 统一执行，幂等）
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 建表：主表 + 成员关联表（组内去重唯一约束 + 索引）
  async init() {
    // info 项目集主表创建
    await this.create({
      name: GROUP_TABLE,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 项目集名称（允许重名）
        table.string('name').notNullable();
        // info 描述
        table.string('description').nullable();
        // info 置顶（与项目主表一致，预留）
        table.integer('isTop').notNullable().defaultTo(0);
        // info 创建时间
        table.integer('createTime').nullable();
        // info 编辑时间
        table.integer('updateTime').nullable();
      },
    });
    // info 项目集成员关联表创建
    await this.create({
      name: MEMBER_TABLE,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 所属项目集 id
        table.integer('groupId').notNullable();
        // info 成员项目 id
        table.integer('projectId').notNullable();
        // info 绑定说明（≤200 字）
        table.string('remark').notNullable();
        // info 角色类型（预置枚举值或自定义文本）
        table.string('role').notNullable();
        // info 组内排序
        table.integer('sort').notNullable().defaultTo(0);
        // info 组内去重唯一约束
        table.unique(['groupId', 'projectId']);
        // info 查询索引
        table.index(['groupId']);
        table.index(['projectId']);
      },
    });
  }

  // info 入参校验：name/remark/role 长度与必填、组内 projectId 去重
  async validateGroupInput(req: CreateProjectGroupRequest): Promise<void> {
    // info 名称必填且 ≤50 字
    const name = (req.name ?? '').trim();
    if (!name) {
      throw new Error('项目集名称不能为空');
    }
    if (name.length > 50) {
      throw new Error('项目集名称不能超过 50 字');
    }
    const members = req.members ?? [];
    const seenProjectIds = new Set<number>();
    for (const member of members) {
      // info 绑定说明必填且 ≤200 字
      const remark = (member.remark ?? '').trim();
      if (!remark) {
        throw new Error('绑定说明不能为空');
      }
      if (remark.length > 200) {
        throw new Error('绑定说明不能超过 200 字');
      }
      // info 角色必填且 ≤50 字
      const role = (member.role ?? '').trim();
      if (!role) {
        throw new Error('角色类型不能为空');
      }
      if (role.length > 50) {
        throw new Error('角色类型不能超过 50 字');
      }
      // info 组内去重
      if (seenProjectIds.has(member.projectId)) {
        throw new Error(`同一项目不能重复绑定: projectId=${member.projectId}`);
      }
      seenProjectIds.add(member.projectId);
    }
  }

  // info 成员录入转插入行（sort 缺省按数组顺序）
  private memberRows(
    groupId: number,
    members: GroupMemberInput[],
  ): {
    groupId: number;
    projectId: number;
    remark: string;
    role: string;
    sort: number;
  }[] {
    return members.map((member, index) => ({
      groupId,
      projectId: member.projectId,
      remark: member.remark.trim(),
      role: member.role.trim(),
      sort: member.sort ?? index,
    }));
  }

  // info 新增项目集（顺序写主表 + 成员，与 basicsProject.add 既有模式一致），返回组 id
  async add(req: CreateProjectGroupRequest): Promise<number> {
    // info 入参统一校验
    await this.validateGroupInput(req);
    const members = req.members ?? [];
    // info 插入主表
    const groupId = (await this.insertSql({
      name: GROUP_TABLE,
      data: {
        name: req.name.trim(),
        description: req.description ?? null,
        isTop: 0,
        createTime: +new Date(),
      },
    })) as number;
    // info 批量插入成员
    if (members.length) {
      await this.insertSql({
        name: MEMBER_TABLE,
        data: this.memberRows(groupId, members),
      });
    }
    return groupId;
  }

  // info 编辑项目集（members 全量覆盖），组不存在抛错
  async edit(req: EditProjectGroupRequest): Promise<boolean> {
    // info 入参统一校验
    await this.validateGroupInput(req);
    const members = req.members ?? [];
    // info 组必须存在
    const exist = await this.getSqlById<ProjectGroupModel>({
      name: GROUP_TABLE,
      id: req.id,
    });
    if (!exist) {
      throw new Error(`项目集不存在: id=${req.id}`);
    }
    // info 更新主表
    await this.updateSql({
      name: GROUP_TABLE,
      data: {
        name: req.name.trim(),
        description: req.description ?? null,
        updateTime: +new Date(),
      },
      id: req.id,
    });
    // info 全量覆盖成员：先清空旧绑定再插入新绑定
    await this.deleteSql({
      name: MEMBER_TABLE,
      where: ['groupId', req.id],
    });
    if (members.length) {
      await this.insertSql({
        name: MEMBER_TABLE,
        data: this.memberRows(req.id, members),
      });
    }
    return true;
  }

  // info 删除项目集（级联删除成员绑定 + 主表行）
  async remove(id: number): Promise<boolean> {
    // info 先删成员绑定
    await this.deleteSql({
      name: MEMBER_TABLE,
      where: ['groupId', id],
    });
    // info 再删主表行
    await this.deleteSql({ name: GROUP_TABLE, id });
    return true;
  }

  // info 置顶/取消置顶（组不存在抛错）
  async setTop(id: number, isTop: number): Promise<boolean> {
    // info 组必须存在
    const exist = await this.getSqlById<ProjectGroupModel>({
      name: GROUP_TABLE,
      id,
    });
    if (!exist) {
      throw new Error(`项目集不存在: id=${id}`);
    }
    // info 更新置顶标记与编辑时间
    await this.updateSql({
      name: GROUP_TABLE,
      data: { isTop, updateTime: +new Date() },
      id,
    });
    return true;
  }

  // info 分页查询：主表分页 + 批量聚合 memberCount/typeIcons（避免 N+1）
  async query(req: QueryProjectGroupRequest): Promise<QueryProjectGroupResponse> {
    // info 分页参数缺省
    const page = req.page ?? 1;
    const pageSize = req.pageSize ?? 20;
    const data = await this.querySql<ProjectGroupModel>({
      name: GROUP_TABLE as StoreStorageKey,
      page,
      pageSize,
      andWhere: req.keyword
        ? [['name', 'like', `%${req.keyword}%`]]
        : undefined,
      orderBy: [`${GROUP_TABLE}.isTop`, 'desc'],
    });
    // info 当前页组 id 集合
    const ids = data.list.map((item) => item.id);
    // info 批量查询成员行（含 JOIN 项目摘要的类型字段）
    const memberRows = ids.length
      ? (
          await this.querySql<ProjectGroupDetailMember>({
            name: MEMBER_TABLE as StoreStorageKey,
            where: ['groupId', 'IN', ids],
            leftJoin: [
              [
                'PROJECTMANAGESTORE',
                `${MEMBER_TABLE}.projectId`,
                'PROJECTMANAGESTORE.id',
              ],
            ],
            select: [
              `${MEMBER_TABLE}.*`,
              'PROJECTMANAGESTORE.projectType',
            ],
            page: 1,
            pageSize: 10000,
          })
        ).list
      : [];
    // info 内存聚合：memberCount 与去重 typeIcons（孤儿项目无类型，忽略）
    const list: ProjectGroupListItem[] = data.list.map((group) => {
      const groupMembers = memberRows.filter(
        (member) => member.groupId === group.id,
      );
      const typeIcons = [
        ...new Set(
          groupMembers
            .map((member) => member.projectType)
            .filter((type): type is string => !!type),
        ),
      ];
      return {
        ...group,
        memberCount: groupMembers.length,
        typeIcons,
      };
    });
    return {
      list,
      page,
      pageSize,
      total: data.total,
    };
  }

  // info 详情：组信息 + 成员列表（JOIN 项目摘要），返回前清理孤儿绑定
  async detail(id: number): Promise<ProjectGroupDetailResponse> {
    // info 组必须存在
    const group = await this.getSqlById<ProjectGroupModel>({
      name: GROUP_TABLE,
      id,
    });
    if (!group) {
      throw new Error(`项目集不存在: id=${id}`);
    }
    // info 成员 JOIN 项目主表取摘要
    const joined = (
      await this.querySql<ProjectGroupDetailMember>({
        name: MEMBER_TABLE as StoreStorageKey,
        where: ['groupId', id],
        leftJoin: [
          [
            'PROJECTMANAGESTORE',
            `${MEMBER_TABLE}.projectId`,
            'PROJECTMANAGESTORE.id',
          ],
        ],
        select: [
          `${MEMBER_TABLE}.*`,
          'PROJECTMANAGESTORE.projectName',
          'PROJECTMANAGESTORE.projectType',
          'PROJECTMANAGESTORE.projectLocalPath',
        ],
        page: 1,
        pageSize: 10000,
      })
    ).list;
    // info 孤儿绑定（项目已删）清理后不再返回
    const members = joined.filter(
      (member): member is ProjectGroupDetailMember =>
        !!member.projectName,
    );
    return {
      ...group,
      members,
    };
  }

  // info 预留反查：按项目 id 查所在项目集（后续 CLI 接入消费）
  async queryGroupsByProject(projectId: number): Promise<ProjectGroupModel[]> {
    // info 先查绑定行
    const memberRows = (
      await this.querySql<{ groupId: number }>({
        name: MEMBER_TABLE as StoreStorageKey,
        where: ['projectId', projectId],
        page: 1,
        pageSize: 10000,
      })
    ).list;
    // info 逐组取主表信息
    const groups = await Promise.all(
      memberRows.map((row) =>
        this.getSqlById<ProjectGroupModel>({
          name: GROUP_TABLE,
          id: row.groupId,
        }),
      ),
    );
    // info 过滤空值（组已被删的脏行）
    return groups.filter(
      (group): group is ProjectGroupModel => !!group,
    );
  }
}

// info 单例导出
export const BasicsProjectGroup = new BasicsProjectGroupClass();

// info 校验函数独立导出（供 handler 复用与单测）
export async function validateGroupInput(
  req: CreateProjectGroupRequest,
): Promise<void> {
  return BasicsProjectGroup.validateGroupInput(req);
}
