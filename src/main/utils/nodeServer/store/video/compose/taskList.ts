import { StoreStorageKey } from '../../../../../consts';
import { ListModel } from '../../listModel';
import { ComposeTask } from '../../../types/video/compose';
import { PageTypeProps } from '../../../types';
import { VideoTaskStatus } from '../../../types/video/taskStatus';

class ComposeTaskListStoreClass extends ListModel {
  modelKey = StoreStorageKey.VideoComposeTaskListStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('name').nullable();
        table.string('uuid').nullable();
        table.string('videoPath').notNullable();
        table.string('audioPath').notNullable();
        table.string('subtitlePath').nullable();
        table.string('exportPath').notNullable();
        table.string('rename').notNullable();
        table.string('mode').notNullable();
        table.float('audioStart').nullable();
        table.float('audioEnd').nullable();
        table.string('subtitleStyle').notNullable();
        table.string('fontSizeMode').notNullable();
        table.integer('customFontSize').nullable();
        table.string('status').notNullable();
        table.string('statusDict').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info 列表默认按创建时间倒序，状态筛选再排序：分别补单列与联合索引
      indexes: [
        { name: 'idx_video_compose_task_create_time', columns: ['createTime'] },
        {
          name: 'idx_video_compose_task_status_create_time',
          columns: ['status', 'createTime'],
        },
      ],
      columns: [
        {
          name: this.modelKey,
          columnName: 'uuid',
          definition: (table) => table.string('uuid').nullable(),
          type: 'varchar',
          nullable: true,
        },
      ],
    });
  }

  public async add(data: ComposeTask) {
    return await this.insertSql<ComposeTask>({
      name: this.modelKey,
      data: {
        ...data,
        createTime: data.createTime ?? +new Date(),
        updateTime: data.updateTime ?? +new Date(),
      },
    });
  }

  public async edit(id: string, editData: Partial<ComposeTask>) {
    await this.updateSql<Partial<Omit<ComposeTask, 'id'>>>({
      name: this.modelKey,
      data: { ...editData, updateTime: +new Date() },
      id,
    });
    return id;
  }

  public async del(id: string) {
    await this.deleteSql({ name: this.modelKey, where: ['id', id] });
  }

  public async query({
    page,
    pageSize,
    status,
  }: PageTypeProps & { status?: VideoTaskStatus }) {
    const data = await this.querySql<ComposeTask>({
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

  public async queryAll(status?: VideoTaskStatus): Promise<ComposeTask[]> {
    const data = await this.query({ page: 1, pageSize: 50000, status });
    return data.list as ComposeTask[];
  }

  public async detail({
    id,
  }: {
    id: string;
  }): Promise<ComposeTask | undefined> {
    const data = await this.getSqlById<ComposeTask>({
      name: this.modelKey as StoreStorageKey,
      where: ['id', id],
    });
    return data;
  }
}

export const ComposeTaskListModel = new ComposeTaskListStoreClass();
