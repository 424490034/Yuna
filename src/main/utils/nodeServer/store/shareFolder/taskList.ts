import { z } from 'zod';
import { StoreStorageKey } from '../../../../consts';
import { PageTypeProps } from '../../types';
import {
  ShareFolderExtendJson,
  ShareFolderModel,
  ShareFolderRequest,
} from '../../types/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { ListModel } from '../listModel';
import { randomCode } from '../../utils/randomCode';
import { isExistFolder } from '../../../node/utils';
import { dynamicCreateDownloadRouter } from '../../utils/staticResourceHost';
import { OperateFolderType } from '../../types/shareFolder/taskType';

// info 创建时字段校验
const CreateFieldVerify = z.object({
  fileType: z.string(),
  name: z.string(),
  sharePath: z.string().optional(),
  extendJson: z.string().optional(),
  routePrefix: z.string().optional(),
});

class ShareFolderStoreClass extends ListModel {
  modelKey = StoreStorageKey.ShareFileTaskStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
      this.resetStatus(true);
    });
  }

  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 文件名称
        table.string('name').nullable();
        // info 任务状态
        table.string('status').notNullable();
        // info 任务文件类型
        table.string('fileType').notNullable();
        // info 路由前缀
        table.string('routePrefix').notNullable();
        // info 共享路径
        table.string('sharePath').notNullable();
        // info 自动启动
        table.integer('autoStart').notNullable().defaultTo(0);
        // info 文件强匹配
        table.integer('openFolderListen').notNullable().defaultTo(1);
        // info 扩展json
        table.string('extendJson').nullable();
        // info 创建时间
        table.integer('createTime').nullable();
        // info 编辑时间
        table.integer('updateTime').nullable();
      },
    });
  }
  // info 移除指定转码任务
  public async remove(id: number) {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', id],
    });
  }
  async add(data: ShareFolderRequest) {
    const verifyData = this.fieldVerify(CreateFieldVerify, data);

    return await this.insertSql<Omit<ShareFolderModel, 'id'>>({
      name: this.modelKey,
      data: {
        ...verifyData,
        status: TaskStatusKeys.Wait,
        createTime: +new Date(),
        routePrefix: verifyData.routePrefix
          ? verifyData.routePrefix
          : randomCode(),
        autoStart: 0,
        openFolderListen: 0,
      },
    });
  }

  public async resetStatus(isAutoStart = false) {
    const list = await this.getTaskList();

    // info 自启动
    if (isAutoStart) {
      list.map(async (item) => {
        if (item.autoStart === 1) {
          const isHave = await isExistFolder(item.sharePath);
          const extendData = (
            item.extendJson ? JSON.parse(item.extendJson) : {}
          ) as ShareFolderExtendJson;
          if (isHave) {
            dynamicCreateDownloadRouter({
              absolutePath: item.sharePath,
              routePrefix: item.routePrefix,
              isMessage: false,
              openFolder:
                item.fileType === OperateFolderType.File
                  ? false
                  : item.openFolderListen === 0,
              openOperate:
                item.fileType === OperateFolderType.File
                  ? false
                  : extendData.openUserOperate === 1,
              openClipboard:
                item.fileType === OperateFolderType.File
                  ? false
                  : extendData.openClipboard === 1,
            });
            await ShareFolderStore.updateStatus(item.id, TaskStatusKeys.Open);
          }
        } else this.updateStatus(item.id, TaskStatusKeys.Stop);
      });
    }
  }

  // info 指定修改任务状态
  public async updateStatus(id: number, status: TaskStatusKeys) {
    const result = await this.updateSql<{
      status: TaskStatusKeys;
      updateTime: number;
    }>({
      name: this.modelKey,
      data: {
        status,
        updateTime: +new Date(),
      },
      id,
    });
    return result;
  }
  // info 指定修改自启动状态
  public async updateAutoStatus(id: number, autoStart: 0 | 1) {
    const result = await this.updateSql<{
      autoStart: 0 | 1;
      updateTime: number;
    }>({
      name: this.modelKey,
      data: {
        autoStart,
        updateTime: +new Date(),
      },
      id,
    });
    return result;
  }
  // info 指定修改额外状态
  public async updateExtendJsonStatus(
    id: number,
    extendJson: ShareFolderExtendJson,
  ) {
    const result = await this.updateSql<{
      extendJson: string;
      updateTime: number;
    }>({
      name: this.modelKey,
      data: {
        extendJson: JSON.stringify(extendJson),
        updateTime: +new Date(),
      },
      id,
    });
    return result;
  }
  // info 指定修改文件夹监听状态
  public async updateFolderListenStatus(id: number, openFolderListen: 0 | 1) {
    const result = await this.updateSql<{
      openFolderListen: 0 | 1;
      updateTime: number;
    }>({
      name: this.modelKey,
      data: {
        openFolderListen,
        updateTime: +new Date(),
      },
      id,
    });
    return result;
  }
  // info 修改任务任务
  public async update(id: number, data: ShareFolderRequest) {
    const result = await this.updateSql<
      Omit<ShareFolderModel, 'id' | 'status' | 'routePrefix'>
    >({
      name: this.modelKey,
      data: {
        ...data,
        autoStart: 0,
        updateTime: +new Date(),
      },
      id,
    });

    return result;
  }
  // info 查询分页共享任务
  public async query({
    page,
    pageSize,
    status,
  }: PageTypeProps & { status?: TaskStatusKeys }) {
    const data = await this.querySql<ShareFolderModel>({
      name: this.modelKey as StoreStorageKey,
      where: status ? ['status', status] : undefined,
      page,
      pageSize,
      orderBy: ['createTime', 'desc'],
    });

    return {
      list: this.paginate({ page, pageSize, list: data.list }),
      page,
      pageSize,
      total: data.total,
    };
  }

  // info 查询指定id信息
  public async detail({ id }: { id: number }) {
    const data = await this.getSqlById<ShareFolderModel>({
      name: this.modelKey as StoreStorageKey,
      where: [`${this.modelKey}.id`, id],
    });

    return data;
  }
  // info 获取所有共享任务
  private async getTaskList(): Promise<ShareFolderModel[]> {
    return (
      await this.query({
        page: 1,
        pageSize: 50000,
      })
    ).list;
  }
  // info 查询所有共享任务
  public async queryAll(status?: TaskStatusKeys) {
    const list = await this.getTaskList();
    if (status) {
      const statusList = list.filter((item) => item.status === status);

      return statusList;
    }

    return list;
  }
  // warning 移除全部数据 高危操作
  public removeAll() {
    this.truncateSql(this.modelKey);
  }
}

export const ShareFolderStore = new ShareFolderStoreClass();
