import {
  FilterToVideoStatus,
  VideoFilterStatus,
} from '../../../../../../renderer/src/features/video/pages/VideoContent/consts/filterVideo';
import { StoreStorageKey } from '../../../../../consts';
import { VideoTaskRequest } from '../../../server/video/task/add';
import { PageTypeProps } from '../../../types';
import { VideoTask } from '../../../types/video';
import {
  VideoTaskStatus,
  VideoTaskStatusDict,
} from '../../../types/video/taskStatus';
import { startVideoFormat } from '../../../utils/format';
import { ListModel } from '../../listModel';

class TaskListModelClass extends ListModel {
  modelKey = StoreStorageKey.VideoTaskListStore;
  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }
  private async init() {
    // info 表创建
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.string('id').primary();
        // info 导出文件夹
        table.string('exportPath').nullable();
        // info 源文件路径
        table.string('filePath').notNullable();
        // info 重命名
        table.string('rename').nullable();
        // info 导出格式
        table.string('formatType').nullable();
        // info 文件名称
        table.string('name').nullable();
        // info 转码状态
        table.string('status').notNullable();
        // info 转码转义
        table.string('statusDict').notNullable();
        // info 创建时间
        table.integer('createTime').nullable();
        // info 编辑时间
        table.integer('updateTime').nullable();
      },
      // info 列表默认按创建时间倒序，状态筛选再排序：分别补单列与联合索引
      indexes: [
        { name: 'idx_video_task_create_time', columns: ['createTime'] },
        { name: 'idx_video_task_status_create_time', columns: ['status', 'createTime'] },
      ],
    });
  }

  // info 批量新增转码任务
  public async add(taskData: VideoTaskRequest[]) {
    for (let index = 0; index < taskData.length; index++) {
      const element = taskData[index];

      await this.insertSql<VideoTask>({
        name: this.modelKey,
        data: {
          ...element,
          id: this.getId(),
          createTime: +new Date(),
          status: VideoTaskStatus.WaitFormat,
          statusDict: VideoTaskStatusDict[VideoTaskStatus.WaitFormat],
        },
      });
    }
    return;
  }

  // info 指定修改转码状态
  public async updateStatus(id: string, status: VideoTaskStatus) {
    const result = await this.updateSql<{
      status: VideoTaskStatus;
      statusDict: string;
      updateTime: number;
    }>({
      name: this.modelKey,
      data: {
        status,
        statusDict: VideoTaskStatusDict[status],
        updateTime: +new Date(),
      },
      id,
    });
    return result;
  }

  // info 修改转码任务
  public async update(id: string, data: VideoTaskRequest) {
    const result = await this.updateSql<
      Omit<VideoTask, 'id' | 'status' | 'statusDict'>
    >({
      name: this.modelKey,
      data: {
        ...data,
        updateTime: +new Date(),
      },
      id,
    });

    return result;
  }

  // info 查询指定id信息
  public async detail({ id }: { id: string }) {
    const data = await this.getSqlById<VideoTask>({
      name: this.modelKey as StoreStorageKey,
      where: [`${this.modelKey}.id`, id],
    });

    return data;
  }

  // info 查询分页项目信息
  public async query({
    page,
    pageSize,
    status,
  }: PageTypeProps & { status?: VideoTaskStatus }) {
    const data = await this.querySql<VideoTask>({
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

  // info 自动转码任务- 检查后续未转码任务 自动开启下一个
  public async autoStartFormat() {
    const waitList = await this.queryAll(VideoTaskStatus.WaitFormat);

    if (waitList?.length > 0) {
      startVideoFormat(waitList[0].id);
    }
  }

  // info 根据列表筛选项查询
  public async queryFilterAll(status?: VideoFilterStatus) {
    const list = await this.getTaskList();
    if (status) {
      const statusMap = FilterToVideoStatus[status];

      const statusList = list.filter((item) => {
        return statusMap.indexOf(item.status) !== -1;
      });

      return statusList;
    }
    return list;
  }

  // info 查询所有项目信息
  public async queryAll(status?: VideoTaskStatus) {
    const list = await this.getTaskList();

    if (status) {
      const statusList = list.filter((item) => item.status === status);

      return statusList;
    }

    return list;
  }

  // info 移除指定转码任务
  public async remove(id: string) {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', id],
    });
  }

  // warning 移除全部数据 高危操作
  public removeAll() {
    this.truncateSql(this.modelKey);
  }

  // info 获取所有转码任务
  private async getTaskList(): Promise<VideoTask[]> {
    return (
      await this.query({
        page: 1,
        pageSize: 50000,
      })
    ).list;
  }
}

// info 默认导出单例模式
export const TaskListModel = new TaskListModelClass();
