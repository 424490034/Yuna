import { StoreStorageKey } from '../../../../consts';
import { PageTypeProps } from '../../types';
import {
  EditShortcutSqlData,
  getShortcutNameQueryValues,
  getShortcutTypeQueryValues,
  InsertShortcutSqlData,
  normalizeShortcutSourceType,
  normalizeShortcutStartMap,
  ShortcutSourceType,
  ShortcutSqlModel,
} from '../../types/desktopLnk/ShortcutSql';
import { ShortcutStartInitOptionsMap } from '../../types/desktopLnk/ShortcutStartMap';
import { ListModel } from '../listModel';
import { DesktopAppShortcutDetailRequest } from '../../server/desktopLnk/shortcut/detail';

class DesktopAppShortcutListClass extends ListModel {
  modelKey = StoreStorageKey.ShortcutAppDataBase;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 表创建
  async init() {
    const hasTable = await this.isHaveTable(this.modelKey);

    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 外部应用/内部应用
        table.string('type').notNullable();
        // info 全局注册/软件内注册
        table.integer('global').nullable().defaultTo(1);
        // info 是否禁用
        table.integer('open').nullable().defaultTo(1);
        // info 注册快捷键时失败
        table.integer('registerStatus').nullable();
        // info 快捷键标识或者exe路径
        table.string('name').notNullable();
        // info 注册快捷键
        table.string('shortcut').notNullable();
        // info 联动自启动 1为启用 0为禁用
        table.integer('autoStart').nullable().defaultTo(0);
        // info 联动启动次数 默认为1
        table.integer('autoStartCount').nullable().defaultTo(1);
        // info 最后修改时间
        table.integer('updateTime').nullable();
        // info 创建时间
        table.integer('createTime').nullable();
      },
      columns: [
        {
          name: this.modelKey,
          columnName: 'autoStart',
          type: 'integer',
          definition: (table) => {
            // info 联动自启动 1为启用 0为禁用
            table.integer('autoStart').nullable().defaultTo(0);
          },
          nullable: true,
        },
        {
          name: this.modelKey,
          columnName: 'autoStartCount',
          type: 'integer',
          definition: (table) => {
            // info 联动启动次数 默认为1
            table.integer('autoStartCount').nullable().defaultTo(1);
          },
          nullable: true,
        },
      ],
    });

    // info 仅在表首次创建时初始化数据，避免重复插入
    if (!hasTable) {
      await this.initData();
    }
  }

  // info 表创建时初始化数据
  async initData() {
    await Promise.all(
      ShortcutStartInitOptionsMap.map(async (item) => {
        await this.insertShortcut({
          type: ShortcutSourceType.YuanPlatform,
          global: item.global,
          open: item.open,
          name: item.name,
          shortcut: item.shortcut,
          autoStart: item.autoStart,
          autoStartCount: item.autoStartCount,
        });
      }),
    );
  }

  public async insertVerifyHaveShortcut(shortcut: string, global: number) {
    const data = await this.querySql({
      name: this.modelKey,
      page: 1,
      pageSize: 120000,
      where: ['shortcut', shortcut],
      andWhere: [['global', global]],
    });

    return data.list.length > 0;
  }

  // info 插入数据
  public async insertShortcut(data: InsertShortcutSqlData) {
    return await this.insertSql<Omit<ShortcutSqlModel, 'id'>>({
      name: this.modelKey,
      data: {
        ...data,
        createTime: +new Date(),
      },
    });
  }

  // info 启用/禁用
  public async enable(id: number, enable: number) {
    if (enable === undefined) {
      throw '开关未传入';
    }
    return await this.updateSql<Partial<Omit<ShortcutSqlModel, 'id'>>>({
      name: this.modelKey,
      data: {
        open: enable,
        updateTime: +new Date(),
      },
      id,
    });
  }

  // info 注册失败修改参数
  public async registerStatus(id: number, status = 1) {
    return await this.updateSql<Partial<Omit<ShortcutSqlModel, 'id'>>>({
      name: this.modelKey,
      data: {
        registerStatus: status,
        updateTime: +new Date(),
      },
      id,
    });
  }
  // info 编辑数据
  public async editShortcut({ id, ...rest }: EditShortcutSqlData) {
    return await this.updateSql<Partial<Omit<ShortcutSqlModel, 'id'>>>({
      name: this.modelKey,
      data: {
        ...rest,
        updateTime: +new Date(),
      },
      id,
    });
  }

  // info 查询列表
  public async query({
    page,
    pageSize,
    name,
    type,
    open,
  }: PageTypeProps & {
    name?: string;
    type?: ShortcutSourceType;
    open?: number;
  }) {
    const whereFilter = [
      type ? ['type', getShortcutTypeQueryValues(type)] : undefined,
      open !== undefined ? ['open', open] : undefined,
    ].filter((item) => !!item);

    const data = await this.querySql<ShortcutSqlModel>({
      name: this.modelKey,
      where: name ? ['name', 'like', `%${name}%`] : undefined,
      andWhere: whereFilter.length > 0 ? whereFilter : undefined,
      page,
      pageSize,
    });

    return {
      // 兼容老数据：归一化历史持久化的旧枚举值
      list: data.list.map((item) => ({
        ...item,
        type: normalizeShortcutSourceType(item.type),
        name: normalizeShortcutStartMap(item.name),
      })),
      page,
      pageSize,
      total: data.total,
    };
  }

  // info 查询全部
  public async queryAll({
    name,
    type,
    open,
    global,
  }: {
    name?: string;
    type?: ShortcutSourceType;
    open?: number;
    global?: number;
  }) {
    const whereFilter = [
      global !== undefined ? ['global', global] : undefined,
      type ? ['type', getShortcutTypeQueryValues(type)] : undefined,
      open !== undefined ? ['open', open] : undefined,
    ].filter((item) => !!item);

    const data = await this.querySql<ShortcutSqlModel>({
      name: this.modelKey,
      where: name ? ['name', 'like', `%${name}%`] : undefined,
      page: 1,
      pageSize: 10000,
      andWhere: whereFilter.length > 0 ? whereFilter : undefined,
    });

    // 兼容老数据：归一化历史持久化的旧枚举值
    return data.list.map((item) => ({
      ...item,
      type: normalizeShortcutSourceType(item.type),
      name: normalizeShortcutStartMap(item.name),
    }));
  }

  // info 删除数据
  public async delShortcut(id: number) {
    return await this.deleteSql({
      name: this.modelKey,
      id,
    });
  }

  // info 单个查询
  public async detail({ name, id }: DesktopAppShortcutDetailRequest) {
    if (id) {
      const data =
        (await this.getSqlById<ShortcutSqlModel>({
          name: this.modelKey as StoreStorageKey,
          id,
        })) || ({} as ShortcutSqlModel);

      return {
        ...data,
        // 兼容老数据：归一化历史持久化的旧枚举值
        type: normalizeShortcutSourceType(data.type),
        name: normalizeShortcutStartMap(data.name),
      };
    }
    const data =
      (await this.getSqlById<ShortcutSqlModel>({
        name: this.modelKey as StoreStorageKey,
        // 兼容老数据：新值查询时同时匹配旧值
        where: name ? ['name', getShortcutNameQueryValues(name)] : undefined,
      })) || ({} as ShortcutSqlModel);

    return {
      ...data,
      // 兼容老数据：归一化历史持久化的旧枚举值
      type: normalizeShortcutSourceType(data.type),
      name: normalizeShortcutStartMap(data.name),
    };
  }
}

export const DesktopAppShortcutList = new DesktopAppShortcutListClass();
