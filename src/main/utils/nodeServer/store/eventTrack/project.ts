import dayjs from 'dayjs';
import { StoreStorageKey } from '../../../../consts';
import {
  FilterTimeType,
  MonthFilterProps,
  PageTypeProps,
  ProjectFilterKeys,
} from '../../types';
import {
  BasicsProjectEventResponse,
  CreateProjectEventTrackRequest,
  EventTrackActionTypes,
  ProjectEventTrackModel,
} from '../../types/eventTrack/projectEventTrack';
import { ListModel } from '../listModel';

type NowMonthStatProps = {
  list: ProjectEventTrackModel[];
  filters?: MonthFilterProps;
  timeType: FilterTimeType;
};

class ProjectEventTrackClass extends ListModel {
  modelKey = StoreStorageKey.ProjectEventTrackStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
      await this.dataMigration();
    });
  }

  async init() {
    // info 主表创建
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 项目id
        table.integer('projectId').notNullable();
        // info 创建时间
        table.integer('createTime').nullable();
        // info 修改时间
        table.integer('updateTime').nullable();
        // info 操作类型
        table.string('actionType').notNullable();
        // info 运行指令
        table.string('order').nullable();
      },
    });
  }

  async dataMigration() {
    const list = this.getStore<ProjectEventTrackModel[]>(this.modelKey);

    if (!list || !list.length) {
      return;
    }

    // 迁移数据
    // info 分片插入 防止数据过多导致报错
    const chunkSize = 50;
    const mappedList = list.map((item) => ({
      projectId: item.projectId,
      createTime: item.createTime,
      updateTime: item.updateTime,
      actionType: item.actionType,
      order: item.order,
    }));

    for (let i = 0; i < mappedList.length; i += chunkSize) {
      const chunk = mappedList.slice(i, i + chunkSize);
      await this.insertSql({
        name: this.modelKey,
        data: chunk,
      });
    }

    this.removeStore(this.modelKey);
  }

  // info 新增数据埋点
  async add(trackData: CreateProjectEventTrackRequest) {
    await this.insertSql({
      name: this.modelKey,
      data: {
        ...trackData,
        createTime: +new Date(),
      },
    });
    return true;
  }

  // info 查询分页埋点信息
  public async query({ page, pageSize }: PageTypeProps) {
    const res = await this.querySql<ProjectEventTrackModel>({
      name: this.modelKey,
      page,
      pageSize,
      orderBy: ['createTime', 'desc'],
    });

    return {
      list: res.list,
      page,
      pageSize,
      total: res.total,
    };
  }

  // info 查询所有埋点信息
  public async queryAll() {
    return this.getEventTrackList();
  }

  // info 项目相关统计查询
  public async queryProjectStat(
    projectId: number,
    dateTime: number = +dayjs().startOf('day'),
  ) {
    const list = await this.getEventTrackListByProjectIdAndTime(
      projectId,
      dateTime,
    );

    const editType = [
      // info 修改次数
      EventTrackActionTypes.Create,
      EventTrackActionTypes.Update,
    ];

    const startType = [
      // info 快捷启动
      EventTrackActionTypes.Vscode,
      EventTrackActionTypes.AndroidStudio,
      EventTrackActionTypes.Cmd,
      EventTrackActionTypes.Explorer,
      EventTrackActionTypes.Idea,
      EventTrackActionTypes.PowerShell,
      EventTrackActionTypes.WeChats,
    ];

    const orderType = [
      // info 指令启动次数
      EventTrackActionTypes.InsideRunOrder,
      EventTrackActionTypes.SystemRunOrder,
      EventTrackActionTypes.CustomOrder,
    ];

    // info 进行统计项目操作数和时间
    const editProjectNum = list.reduce(
      (acc, item) => {
        if (
          item.projectId === projectId &&
          editType.indexOf(item.actionType) !== -1 &&
          (item.createTime as number) >= dateTime
        ) {
          return {
            ...acc,
            editNum: acc.editNum + 1,
          };
        }

        if (
          item.projectId === projectId &&
          startType.indexOf(item.actionType) !== -1 &&
          (item.createTime as number) >= dateTime
        ) {
          return {
            ...acc,
            startNum: acc.startNum + 1,
          };
        }

        if (
          item.projectId === projectId &&
          orderType.indexOf(item.actionType) !== -1 &&
          (item.createTime as number) >= dateTime
        ) {
          return {
            ...acc,
            orderRunNum: acc.orderRunNum + 1,
          };
        }

        return acc;
      },
      {
        editNum: 0,
        startNum: 0,
        orderRunNum: 0,
      },
    );

    return editProjectNum;
  }
  // info 删除埋点数据
  async remove(id: string) {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', '=', id],
    });
  }

  // info 删除埋点数据
  async removeProjectTrack(projectId: number) {
    await this.deleteSql({
      name: this.modelKey,
      where: ['projectId', '=', projectId],
    });
  }

  // info 修改埋点数据
  async update(id: string, trackData: ProjectEventTrackModel) {
    await this.updateSql({
      name: this.modelKey,
      where: ['id', '=', id],
      data: {
        ...trackData,
        updateTime: +new Date(),
      },
    });
  }

  // info 统计相关
  public async queryBasicsStat(
    filterKey: ProjectFilterKeys,
  ): Promise<BasicsProjectEventResponse> {
    const list = await this.getEventTrackList();

    const createFunc = {
      [ProjectFilterKeys.Week]: () => this.nowWeekStat(list).stat,
      [ProjectFilterKeys.Month]: () =>
        this.nowMonthStat({ list, timeType: 'createTime' }).stat,
      [ProjectFilterKeys.All]: () => list.length,
    };

    const updateFunc = {
      [ProjectFilterKeys.Week]: () => this.nowWeekStat(list, 'updateTime').stat,
      [ProjectFilterKeys.Month]: () =>
        this.nowMonthStat({ list, timeType: 'updateTime' }).stat,
      [ProjectFilterKeys.All]: () => list.length,
    };
    return {
      total: list.length, // info 项目总数
      createTotal: createFunc[filterKey]?.(), // info 对应新增总数
      updateTotal: updateFunc[filterKey]?.(), // info 对应修改总数
    };
  }

  // info 本周数据统计
  private nowWeekStat(
    list: ProjectEventTrackModel[],
    timeType: FilterTimeType = 'createTime',
  ) {
    const weekTime = +dayjs().startOf('week');

    const newList = list.filter(
      (item) => item[timeType] && (item?.[timeType] as number) >= weekTime,
    );

    return {
      stat: newList.length,
      list: newList,
    };
  }

  // info 本月数据统计 filters 不传默认当前月
  private nowMonthStat({
    list,
    filters,
    timeType = 'createTime',
  }: NowMonthStatProps) {
    const { year, month } = this.getFilterYear(filters);

    const { startNum, endNum } = this.getMonthRange(year, month);

    const newList = list.filter((item) => {
      return (
        item[timeType] &&
        (item?.[timeType] as number) >= startNum &&
        (item?.[timeType] as number) <= endNum
      );
    });

    return {
      stat: newList.length,
      list: newList,
    };
  }

  // info 根据时间范围查询埋点信息
  public async getEventTrackListByTimeRange(
    startTime: number,
    endTime: number,
  ) {
    const res = await this.querySql<ProjectEventTrackModel>({
      name: this.modelKey,
      page: 1,
      andWhere: [
        ['createTime', '>=', startTime],
        ['createTime', '<=', endTime],
      ],
      pageSize: 100000,
    });
    return res.list;
  }

  private async getEventTrackListByProjectIdAndTime(
    projectId: number,
    dateTime: number,
  ) {
    const res = await this.querySql<ProjectEventTrackModel>({
      name: this.modelKey,
      page: 1,
      andWhere: [
        ['projectId', '=', projectId],
        ['createTime', '>=', dateTime],
      ],
      pageSize: 100000,
    });
    return res.list;
  }

  // info 拿取全部项目埋点数据
  public async getEventTrackList(): Promise<ProjectEventTrackModel[]> {
    const res = await this.querySql<ProjectEventTrackModel>({
      name: this.modelKey,
      page: 1,
      pageSize: 100000,
    });
    return res.list;
  }
}

export const ProjectEventTrack = new ProjectEventTrackClass();
