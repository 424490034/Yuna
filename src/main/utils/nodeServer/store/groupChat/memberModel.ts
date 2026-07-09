import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 成员SQL数据类型 */
interface GroupMemberSql {
  /* 自增主键 */
  id: number;
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 角色显示名称 */
  displayName: string;
  /* 角色头像emoji */
  avatar: string | null;
  /* 角色类型 */
  roleType: string;
  /* 绑定的Agent ID */
  agentId: string | null;
  /* 是否为用户 */
  isUser: boolean;
  /* 加入房间时间 */
  joinedAt: number;
  /* 在线状态 */
  onlineStatus: string;
  /* 状态变更时间戳 */
  lastStatusChangeAt: number | null;
  /* 最后活跃时间 */
  lastActiveAt: number | null;
  /* 状态自定义消息 */
  statusMessage: string | null;
  /* 变更原因 */
  changeReason: string | null;
  /* 能力标签JSON */
  capabilityTags: string | null;
  /* 职责描述 */
  responsibility: string | null;
  /* 角色颜色标识 */
  colorCode: string | null;
  /* 是否为管理员 */
  isAdmin: boolean;
  /* 是否被禁言 */
  isMuted: boolean;
}

/* 创建成员SQL参数 */
interface CreateMemberSql {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 角色显示名称 */
  displayName: string;
  /* 角色头像emoji */
  avatar: string | null;
  /* 角色类型 */
  roleType: string;
  /* 绑定的Agent ID */
  agentId: string | null;
  /* 是否为用户 */
  isUser: boolean;
  /* 加入房间时间 */
  joinedAt: number;
  /* 在线状态 */
  onlineStatus: string;
  /* 状态变更时间戳 */
  lastStatusChangeAt: number | null;
  /* 最后活跃时间 */
  lastActiveAt: number | null;
  /* 状态自定义消息 */
  statusMessage: string | null;
  /* 变更原因 */
  changeReason: string | null;
  /* 能力标签JSON */
  capabilityTags: string | null;
  /* 职责描述 */
  responsibility: string | null;
  /* 角色颜色标识 */
  colorCode: string | null;
  /* 是否为管理员 */
  isAdmin: boolean;
  /* 是否被禁言 */
  isMuted: boolean;
}

class MemberModelClass extends ListModel {
  /* 表名 */
  modelKey = StoreStorageKey.GroupChatMemberStore;

  constructor() {
    super();
    /* 注册建表函数 */
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /* 初始化建表 */
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        /* 自增主键 */
        table.increments('id').primary();
        /* 房间ID */
        table.string('roomId').notNullable();
        /* 角色ID */
        table.string('roleId').notNullable();
        /* 角色显示名称 */
        table.string('displayName').notNullable();
        /* 角色头像emoji */
        table.string('avatar').nullable();
        /* 角色类型 */
        table.string('roleType').notNullable();
        /* 绑定的Agent ID */
        table.string('agentId').nullable();
        /* 是否为用户 */
        table.boolean('isUser').notNullable().defaultTo(false);
        /* 加入房间时间 */
        table.integer('joinedAt').notNullable();
        /* 在线状态 */
        table.string('onlineStatus').notNullable().defaultTo('unregistered');
        /* 状态变更时间戳 */
        table.integer('lastStatusChangeAt').nullable();
        /* 最后活跃时间 */
        table.integer('lastActiveAt').nullable();
        /* 状态自定义消息 */
        table.string('statusMessage').nullable();
        /* 变更原因 */
        table.string('changeReason').nullable();
        /* 能力标签JSON */
        table.text('capabilityTags').nullable();
        /* 职责描述 */
        table.string('responsibility').nullable();
        /* 角色颜色标识 */
        table.string('colorCode').nullable();
        /* 是否为管理员 */
        table.boolean('isAdmin').notNullable().defaultTo(false);
        /* 是否被禁言 */
        table.boolean('isMuted').notNullable().defaultTo(false);
        /* 复合唯一索引：同一房间内角色ID唯一 */
        table.unique(['roomId', 'roleId']);
      },
    });
  }

  /* 添加成员 */
  public async addMember(data: CreateMemberSql) {
    return await this.insertSql<CreateMemberSql>({ name: this.modelKey, data });
  }

  /* 查询房间成员列表 */
  public async queryMembers(roomId: string) {
    return await this.querySql<GroupMemberSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize: 100,
      page: 1,
      orderBy: ['joinedAt', 'asc'],
    });
  }

  /* 根据roomId和roleId查询成员 */
  public async queryMemberByIds(roomId: string, roleId: string) {
    const result = await this.querySql<GroupMemberSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['roleId', roleId]],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 更新成员 */
  public async updateMember(roomId: string, roleId: string, data: Partial<Omit<GroupMemberSql, 'id' | 'roomId' | 'roleId'>>) {
    /* 先查询记录获取自增id */
    const record = await this.queryMemberByIds(roomId, roleId);
    if (!record) return false;
    /* 使用自增id更新 */
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data,
      id: record.id,
    });
  }

  /* 删除成员 */
  public async deleteMember(roomId: string, roleId: string) {
    return await this.deleteSql({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['roleId', roleId]],
    });
  }

  /* 删除房间所有成员 */
  public async deleteMembersByRoomId(roomId: string) {
    return await this.deleteSql({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
    });
  }
}

/* 默认导出单例模式 */
export const MemberModel = new MemberModelClass();
export type { GroupMemberSql, CreateMemberSql };
