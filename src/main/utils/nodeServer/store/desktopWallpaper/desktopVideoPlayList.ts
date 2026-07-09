import { DesktopWallpaper } from '.';
import { StoreStorageKey } from '../../../../consts';
import { DesktopVideoPlayListTypeResponse } from '../../server/desktopWallpaper/playList/query';
import { PageTypeProps } from '../../types';
import {
  DesktopVideoPlayListInsert,
  DesktopVideoPlayListType,
  DesktopVideoPlayToBindList,
  DesktopVideoPlayToListType,
} from '../../types/desktopWallpaper/desktopVideoPlayList';
import { ListModel } from '../listModel';

class DesktopVideoPlayListClass extends ListModel {
  modelKey = StoreStorageKey.WallpaperVideoPlayList;
  modelBindKey = StoreStorageKey.WallpaperVideoPlayToList;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 表创建
  async init() {
    // info 主表创建
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 列表名称
        table.string('name').notNullable();
        // info 列表排序
        table.integer('sort').nullable();
        // info 最后修改时间
        table.integer('updateTime').nullable();
        // info 创建时间
        table.integer('createTime').nullable();
      },
    });

    // info 子表 - 乐享壁纸绑定映射表
    await this.create({
      name: this.modelBindKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 视频播放列表映射id
        table.integer('listId').notNullable();
        // info 绑定壁纸id
        table.integer('wallpaperId').notNullable();
        // info 最后修改时间
        table.integer('updateTime').nullable();
        // info 创建时间
        table.integer('createTime').nullable();
      },
    });
  }
  // info 插入视频播放列表
  public async insertPlayList({ name, sort }: DesktopVideoPlayListInsert) {
    let initSort;
    if (sort === undefined) {
      initSort = await this.maxSql({
        name: this.modelKey,
        max: 'sort as maxSort',
        maxKey: 'maxSort',
      });
    }
    return await this.insertSql<Omit<DesktopVideoPlayListType, 'id'>>({
      name: this.modelKey,
      data: {
        name,
        sort: sort ?? initSort + 1,
        createTime: +new Date(),
      },
    });
  }

  // info 指定排序修改 然后后续排序+1
  public async adjustSortPlayList(
    id: number,
    editData: Partial<DesktopVideoPlayListInsert>,
  ) {
    const detail = await this.detail(id);

    if (!detail) {
      throw '未查询到需修改的数据';
    }

    if (editData.sort === undefined) {
      if (editData.name) await this.editPlayList(id, editData);
      return;
    }
    const currentSort = detail.sort;

    if (currentSort === editData.sort) {
      // 如果排序值没有变化，则不做任何操作
      return;
    }

    if (currentSort < editData.sort) {
      await this.decrementSql({
        name: this.modelKey,
        whereBetween: ['sort', [currentSort + 1, editData.sort]],
        sort: ['sort', 1],
      });
    } else {
      await this.incrementSql({
        name: this.modelKey,
        whereBetween: ['sort', [editData.sort, currentSort - 1]],
        sort: ['sort', 1],
      });
    }

    await this.editPlayList(id, editData);
  }

  // info 编辑指定视频播放列表
  public async editPlayList(
    id: number,
    editData: Partial<DesktopVideoPlayListInsert>,
  ) {
    await this.updateSql<Partial<Omit<DesktopVideoPlayListType, 'id'>>>({
      name: this.modelKey,
      data: {
        ...editData,
        updateTime: +new Date(),
      },
      id,
    });
    return id;
  }
  // info 删除指定列表
  public async delPlayList(id: number) {
    await this.clearPlayListRecord(id);

    await this.deleteSql({
      name: this.modelKey,
      id,
    });
  }

  // info 清空指定列表绑定记录
  private async clearPlayListRecord(listId: number) {
    await this.deleteSql({
      name: this.modelBindKey,
      where: ['listId', listId],
    });
  }

  // info 插入视频列表绑定
  public async insertPlayToBindList(insertData: DesktopVideoPlayToBindList) {
    const isHave = await this.checkIsHaveBind(
      insertData.listId,
      insertData.wallpaperId,
    );

    if (isHave) {
      throw '该视频已绑定';
    }

    return await this.insertSql<Omit<DesktopVideoPlayToListType, 'id'>>({
      name: this.modelBindKey,
      data: {
        ...insertData,
        createTime: +new Date(),
      },
    });
  }

  // info 移除视频绑定的记录
  public async delPlayToBindList(listId: number, wallpaperId: number) {
    return await this.deleteSql({
      name: this.modelBindKey,
      where: ['listId', listId],
      andWhere: [['wallpaperId', wallpaperId]],
    });
  }

  // info 壁纸移除时 删除对应绑定关系
  public async clearAssignVideoToBindList(wallpaperId: number) {
    return await this.deleteSql({
      name: this.modelBindKey,
      where: ['wallpaperId', wallpaperId],
    });
  }

  // info 播放列表查询
  public async query({
    page,
    pageSize,
    name,
  }: PageTypeProps & { name?: string }) {
    const data = await this.querySql<DesktopVideoPlayListType>({
      name: this.modelKey,
      where: name ? ['name', 'like', `%${name}%`] : undefined,
      page,
      pageSize,
      orderBy: ['sort', 'asc'],
    });

    // info 直接批量查询 customOrders 和 quickStartList
    const listIds = data.list.map((element) => element.id);

    const [wallpapers] = await Promise.all([
      this.querySql<DesktopVideoPlayToListType>({
        name: this.modelBindKey as StoreStorageKey,
        where: ['listId', 'IN', listIds],
        page: 1,
        pageSize: 1000,
      }),
    ]);

    const list = await Promise.all(
      data.list.map(async (element) => {
        // info 获取对应id的绑定参数
        const lists = wallpapers.list.filter(
          (order) =>
            (order as DesktopVideoPlayToListType).listId === element.id,
        );

        const infoIds = lists.map((item) => item.wallpaperId);
        // info 进行详情拿取
        const wallpaperInfos = (await DesktopWallpaper.batchQuery(infoIds)).map(
          (res) => {
            return {
              ...res,
              listId: element.id,
              wallpaperId: res.id,
            };
          },
        );

        return {
          ...element,
          wallpapers: wallpaperInfos,
          wallpaperIds: lists.map((item) => item.wallpaperId),
        };
      }),
    );

    return {
      list,
      page,
      pageSize,
      total: data.total,
    };
  }

  async detail(
    id: number,
  ): Promise<DesktopVideoPlayListTypeResponse | undefined> {
    const data =
      (await this.getSqlById<DesktopVideoPlayListType>({
        name: this.modelKey as StoreStorageKey,
        id,
      })) || ({} as DesktopVideoPlayListType);

    const lists = await this.querySql<DesktopVideoPlayToListType>({
      name: this.modelBindKey as StoreStorageKey,
      where: ['listId', 'IN', [id]],
      page: 1,
      pageSize: 1000,
    });

    const infoIds = lists.list.map((item) => item.wallpaperId);

    // info 进行详情拿取
    const wallpaperInfos = (await DesktopWallpaper.batchQuery(infoIds)).map(
      (res) => {
        return {
          ...res,
          listId: id,
          wallpaperId: res.id,
        };
      },
    );

    return {
      ...data,
      wallpapers: wallpaperInfos,
      wallpaperIds: lists.list.map((item) => item.id),
    };
  }

  async checkIsHaveBind(listId: number, wallpaperId: number) {
    const lists = await this.querySql<DesktopVideoPlayToListType>({
      name: this.modelBindKey as StoreStorageKey,
      where: ['listId', 'IN', [listId]],
      andWhere: [['wallpaperId', 'IN', [wallpaperId]]],
      page: 1,
      pageSize: 1000,
    });

    return lists.list.length !== 0;
  }
}

export const DesktopVideoPlayList = new DesktopVideoPlayListClass();
