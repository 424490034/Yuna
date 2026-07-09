import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { PageTypeProps } from '../../types';

/* 房间SQL数据类型 */
interface GroupRoomSql {
  /* 自增主键 */
  id: number;
  /* 房间唯一ID */
  roomId: string;
  /* 房间名称 */
  name: string;
  /* 房间描述 */
  description: string | null;
  /* 房间状态 */
  status: string;
  /* 关联公司ID */
  companyId: string | null;
  /* 房间配置JSON */
  config: string | null;
  /* 创建者 */
  createdBy: string;
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
  /* 最后活跃时间 */
  lastActiveAt: number;
}

/* 创建房间SQL参数 */
interface CreateRoomSql {
  /* 房间唯一ID */
  roomId: string;
  /* 房间名称 */
  name: string;
  /* 房间描述 */
  description: string | null;
  /* 房间状态 */
  status: string;
  /* 关联公司ID */
  companyId: string | null;
  /* 房间配置JSON */
  config: string | null;
  /* 创建者 */
  createdBy: string;
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
  /* 最后活跃时间 */
  lastActiveAt: number;
}

class RoomModelClass extends ListModel {
  /* 表名 */
  modelKey = StoreStorageKey.GroupChatRoomStore;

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
        /* 房间唯一ID */
        table.string('roomId').notNullable().unique();
        /* 房间名称 */
        table.string('name').notNullable();
        /* 房间描述 */
        table.string('description').nullable();
        /* 房间状态 */
        table.string('status').notNullable().defaultTo('active');
        /* 关联公司ID */
        table.string('companyId').nullable();
        /* 房间配置JSON */
        table.string('config').nullable();
        /* 创建者 */
        table.string('createdBy').notNullable();
        /* 创建时间 */
        table.integer('createdAt').notNullable();
        /* 更新时间 */
        table.integer('updatedAt').notNullable();
        /* 最后活跃时间 */
        table.integer('lastActiveAt').notNullable();
      },
    });
  }

  /* 创建房间 */
  public async createRoom(data: CreateRoomSql) {
    return await this.insertSql<CreateRoomSql>({ name: this.modelKey, data });
  }

  /* 查询房间列表（分页） */
  public async queryRooms(params: PageTypeProps & { keyword?: string; status?: string }) {
    return await this.querySql<GroupRoomSql>({
      name: this.modelKey as StoreStorageKey,
      page: params.page,
      pageSize: params.pageSize,
      andWhere: params.keyword ? [['name', 'like', `%${params.keyword}%`]] : undefined,
      orderBy: ['lastActiveAt', 'desc'],
    });
  }

  /* 根据roomId查询房间详情 */
  public async queryRoomById(roomId: string) {
    return await this.getSqlById<GroupRoomSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
    });
  }

  /* 更新房间 */
  public async updateRoom(roomId: string, data: Partial<Omit<GroupRoomSql, 'id' | 'roomId'>>) {
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data,
      where: ['roomId', roomId],
    });
  }

  /* 删除房间（硬删除） */
  public async deleteRoom(roomId: string) {
    return await this.deleteSql({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
    });
  }
}

/* 默认导出单例模式 */
export const RoomModel = new RoomModelClass();
export type { GroupRoomSql, CreateRoomSql };
