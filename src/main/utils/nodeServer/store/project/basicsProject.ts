import { WebProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/webProjectType';
import { OpenOrderCompType } from '../../../../../renderer/src/features/project/consts/openOrderType';
import { NewProjectBasicsConfigFormValues } from '../../../../../renderer/src/features/project/pages/OverviewPage/components/board/components/CreateProject/components/NewProject/consts/form';
import { CustomOrder, CustomOrders } from '../../../../../renderer/src/types';
import { StoreStorageKey } from '../../../../consts';
import {
  MonthFilterProps,
  PageTypeProps,
  ProjectFilterKeys,
} from '../../types';
import { ProjectModel, QuickStart } from '../../types/project/basicsTypes';
import {
  CreateProjectModel,
  CreateProjectRequest,
  InsertProjectMainSql,
  InsertProjectWebSql,
} from '../../types/project/createTypes';
import { InitCompList } from '../../types/project/initOrderList';
import { BasicsStatResponse } from '../../types/project/statistics';
import { ListModel } from '../listModel';
import dayjs from 'dayjs';

type SqlRequire = {
  project_id: number;
};

class BasicsProjectClass extends ListModel {
  modelKey = StoreStorageKey.ProjectManageStore;
  modelQuickStartKey = StoreStorageKey.ProjectManageQuickStartStore;
  modelCustomOrdersKey = StoreStorageKey.ProjectManageCustomOrdersStore;
  modelWebKey = StoreStorageKey.ProjectManageWebStore;
  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
      await this.dataMigration();
    });
  }

  async dataMigration() {
    const list = this.getProjectList();

    if (!list.length) {
      return;
    }
    for (let index = 0; index < list.length; index++) {
      const item = list[index];
      await this.dataBaseMigration(item);
    }

    this.removeAllStore();
  }

  async init() {
    // info 主表创建
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info git远程地址
        table.string('gitServePath').nullable();
        // info 项目名称
        table.string('projectName').notNullable();
        // info 项目路径
        table.string('projectPath').nullable();
        // info 项目类型
        table.string('projectType').notNullable();
        // info 项目本地路径
        table.string('projectLocalPath').notNullable();
        // info 是否添加到项目托盘中
        table.boolean('isTray').nullable();
        // info 创建时间
        table.integer('createTime').nullable();
        // info 编辑时间
        table.integer('updateTime').nullable();
        // info 项目本地路径
        table.integer('isTop').notNullable().defaultTo(0);
      },
      columns: [
        {
          name: this.modelKey,
          columnName: 'isTop',
          type: 'integer',
          definition: (table) => {
            // info 项目本地路径
            table.integer('isTop').notNullable().defaultTo(0);
          },
          nullable: false,
        },
      ],
    });
    // info 子表-项目前端项目专属表创建
    await this.create({
      name: this.modelWebKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 主表id
        table.integer('project_id').notNullable();
        // info 是否初始化安装依赖
        table.boolean('webInitInstall').nullable();
        // info 依赖安装所用工具类型
        table.string('installType').nullable();
        // info web项目类型
        table.string('webProjectType').nullable();
        // info web项目默认启动指令
        table.string('webInitStart').nullable();
        // info web项目默认构建指令
        table.string('webInitBuild').nullable();
      },
    });
    // info 子表-项目自定义指令表创建
    await this.create({
      name: this.modelCustomOrdersKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 主表id
        table.integer('project_id').notNullable();
        // info web项目默认启动指令
        table.string('name').notNullable();
        // info web项目默认启动指令
        table.string('value').notNullable();
      },
    });
    // info 子表-项目快捷启动指令创建
    await this.create({
      name: this.modelQuickStartKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 主表id
        table.integer('project_id').notNullable();
        // info 快捷启动类型
        table.string('type').nullable();
        // info 快捷启动指令内容
        table.string('order').nullable();
        // info 快捷启动指令标题
        table.string('title').nullable();
        // info 快捷启动指令svg
        table.string('svg').nullable();
        // info 快捷启动指令坐标-i
        table.string('i').nullable();
        // info 快捷启动指令坐标-x
        table.integer('x').nullable();
        // info 快捷启动指令坐标-y
        table.integer('y').nullable();
        // info 快捷启动指令坐标-w
        table.integer('w').nullable();
        // info 快捷启动指令坐标-h
        table.integer('h').nullable();
        // info 是否可移动
        table.boolean('moved').nullable();
        // info 是否为静态
        table.boolean('static').nullable();

        // info 自定义指令字段
        table.string('name').nullable();
        // info 自定义指令字段
        table.string('value').nullable();
      },
    });
  }

  private async dataBaseMigration(data: ProjectModel, editId?: number) {
    const { quickStartList, customOrders, ...rest } = data;

    // info 迁移主表
    const sqlId = (await this.insertModelList(
      {
        gitServePath: rest.gitServePath,
        projectName: rest.projectName,
        projectPath: rest.projectPath,
        projectType: rest.projectType,
        projectLocalPath: rest.projectLocalPath,
        isTray: rest.isTray,
        createTime: +new Date(),
      },
      editId,
    )) as number;

    // info 迁移web表专属字段
    await this.insertWebCustom(
      {
        webInitInstall: rest.webInitInstall,
        installType: rest.installType,
        webProjectType: rest.webProjectType,
        webInitStart: rest.webInitStart,
        webInitBuild: rest.webInitBuild,
        project_id: sqlId,
      },
      editId,
    );

    // info 快捷启动数据迁移
    if (!editId && quickStartList) {
      if (quickStartList.length > 0) {
        await this.insertQuickStart(sqlId, quickStartList);
      }
    }

    // info 自定义指令迁移
    if (customOrders) {
      await this.insertCustomOrders(sqlId, customOrders, editId);
    }
  }

  private async insertWebCustom(data: InsertProjectWebSql, editId?: number) {
    if (editId) {
      await this.deleteSql({
        name: this.modelWebKey,
        where: ['project_id', editId],
      });
    }
    return await this.insertSql<InsertProjectWebSql>({
      name: this.modelWebKey,
      data,
    });
  }

  private async insertCustomOrders(
    mainId: number,
    list: CustomOrders,
    editId?: number,
  ) {
    if (editId) {
      await this.deleteSql({
        name: this.modelCustomOrdersKey,
        where: ['project_id', editId],
      });
    }
    
    // info 检查列表是否为空，避免插入空数组导致查询错误
    if (!list || list.length === 0) {
      return;
    }
    
    const insertList = list.map((item) => ({
      ...item,
      project_id: mainId,
    }));

    await this.insertSql<CustomOrder & SqlRequire>({
      name: this.modelCustomOrdersKey,
      data: insertList,
    });
  }

  private async insertQuickStart(mainId: number, list: QuickStart[]) {
    // info 检查列表是否为空，避免插入空数组导致查询错误
    if (!list || list.length === 0) {
      return;
    }
    
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const insertList = list.map(({ id, mid, ...rest }) => ({
      ...rest,
      project_id: mainId,
    }));

    await this.insertSql<Omit<QuickStart, 'id'> & SqlRequire>({
      name: this.modelQuickStartKey,
      data: insertList,
    });
  }

  private async insertModelList(data: InsertProjectMainSql, editId?: number) {
    if (editId) {
      await this.updateSql<Omit<InsertProjectMainSql, 'id'>>({
        name: this.modelKey,
        data: {
          ...data,
          updateTime: +new Date(),
        },
        id: editId,
      });
      return editId;
    }
    return await this.insertSql<Omit<InsertProjectMainSql, 'id'>>({
      name: this.modelKey,
      data,
    });
  }

  // info 新增/创建项目信息
  public async add(ProjectData: CreateProjectRequest): Promise<ProjectModel> {
    // info 初始化默认快捷启动项
    const quickStartList = this.initProjectOrderList(ProjectData);

    // info 迁移主表
    const sqlId = (await this.insertModelList({
      gitServePath: ProjectData.gitServePath,
      projectName: ProjectData.projectName,
      projectPath: ProjectData.projectPath,
      projectType: ProjectData.projectType,
      projectLocalPath: ProjectData.projectLocalPath,
      isTray: ProjectData.isTray,
      createTime: +new Date(),
    })) as number;

    // info 迁移web表专属字段
    await this.insertWebCustom({
      webInitInstall: ProjectData.webInitInstall,
      installType: ProjectData.installType,
      webProjectType: ProjectData.webProjectType,
      webInitStart: ProjectData.webInitStart,
      webInitBuild: ProjectData.webInitBuild,
      project_id: sqlId,
    });

    // info 快捷启动数据迁移
    if (quickStartList) await this.insertQuickStart(sqlId, quickStartList);

    // info 自定义指令迁移
    if (ProjectData.customOrders) {
      await this.insertCustomOrders(sqlId, ProjectData.customOrders);
    }

    return {
      ...ProjectData,
      quickStartList,
      id: sqlId,
    };
  }

  // info 初始化默认快捷启动项
  private initProjectOrderList(
    ProjectData: CreateProjectRequest,
  ): QuickStart[] {
    // desc 默认生成逻辑需要与queryOrderOptions接口同步修改
    const removeStatus = [
      ProjectData.webProjectType !== WebProjectTypeKeys.Mini
        ? OpenOrderCompType.WeChat
        : false,
      ProjectData.webProjectType !== WebProjectTypeKeys.App
        ? OpenOrderCompType.AndroidStudio
        : false,
    ];

    return InitCompList.filter(
      (item) => removeStatus.indexOf(item.type) === -1,
    ).map((item, index) => {
      const { rows, cols } = this.handleGetRowsAndCols(index);
      return {
        ...item,
        i: item.i, // 组件数组key
        y: rows,
        x: cols,
        w: 3,
        h: 1,
      };
    }) as QuickStart[];
  }
  // info 进行默认栅格排列数据生成
  private handleGetRowsAndCols(count: number) {
    const rows = Math.floor(count / 4);
    let cols = count === 0 ? 0 : Math.ceil(count / 4) * 3;
    if (count % 4 === 0) {
      cols = 0;
    } else if (count % 4 === 1) {
      cols = 3;
    } else if (count % 4 === 2) {
      cols = 6;
    } else if (count % 4 === 3) {
      cols = 9;
    }
    return { rows, cols };
  }

  // info 修改项目快捷启动指令
  public async updateQuickStartList(id: number, quickStartList: QuickStart[]) {
    await this.deleteSql({
      name: this.modelQuickStartKey,
      where: ['project_id', id],
    });
    // info 快捷启动数据迁移
    if (quickStartList) await this.insertQuickStart(id, quickStartList);
  }

  // info 项目置顶状态修改
  public async editProjectTop(id: number, isTop: number) {
    await this.updateSql<{ isTop: number }>({
      name: this.modelKey,
      data: {
        isTop,
      },
      id,
    });
  }

  // info 修改项目信息
  public async editProject(
    id: number,
    updateProjectData: NewProjectBasicsConfigFormValues,
  ) {
    const data = await this.get(id);
    
    const newData = {
      ...data,
      ...updateProjectData,
      // info 修改项目目录 同步修改本地目录
      projectLocalPath:
        data.projectPath !== updateProjectData.projectPath
          ? updateProjectData.projectPath
          : data.projectLocalPath,
    };

    await this.dataBaseMigration(newData, id);
  }

  // info 移除指定项目信息
  public async remove(id: number) {
    await this.deleteSql({
      name: this.modelCustomOrdersKey,
      where: ['project_id', id],
    });
    await this.deleteSql({
      name: this.modelWebKey,
      where: ['project_id', id],
    });
    await this.deleteSql({
      name: this.modelQuickStartKey,
      where: ['project_id', id],
    });
    await this.deleteSql({
      name: this.modelKey,
      id,
    });
  }

  // warning 移除全部数据 高危操作
  public removeAll() {
    this.truncateSql(this.modelKey);
    this.truncateSql(this.modelCustomOrdersKey);
    this.truncateSql(this.modelWebKey);
    this.truncateSql(this.modelQuickStartKey);
  }

  // warning 移除全部数据 高危操作
  public removeAllStore() {
    const { modelKey } = this;

    this.setStore<ProjectModel[]>(modelKey, []);
  }

  // info 查询分页项目信息
  public async query({
    page,
    pageSize,
    noDetail = true,
    name,
  }: PageTypeProps & { noDetail?: boolean; name?: string }) {
    const data = await this.querySql<ProjectModel>({
      name: this.modelKey as StoreStorageKey,
      leftJoin: [
        [
          this.modelWebKey,
          `${this.modelKey}.id`,
          `${this.modelWebKey}.project_id`,
        ],
      ],
      page,
      pageSize,
      select: [
        `${this.modelKey}.*`,
        `${this.modelWebKey}.project_id`,
        `${this.modelWebKey}.webInitInstall`,
        `${this.modelWebKey}.installType`,
        `${this.modelWebKey}.webProjectType`,
        `${this.modelWebKey}.webInitStart`,
        `${this.modelWebKey}.webInitBuild`,
      ],
      andWhere: name ? [['projectName', 'like', `%${name}%`]] : undefined,
      orderBy: [`${this.modelKey}.isTop`, 'desc'],
    });

    if (!noDetail) {
      return {
        list: data.list,
        page,
        pageSize,
        total: data.total,
      };
    }

    // info 直接批量查询 customOrders 和 quickStartList
    const projectIds = data.list.map((element) => element.id);

    const [customOrdersList, quickStartList] = await Promise.all([
      this.querySql<CustomOrder>({
        name: this.modelCustomOrdersKey as StoreStorageKey,
        where: ['project_id', 'IN', projectIds],
        page: 1,
        pageSize: 1000,
      }),
      this.querySql<QuickStart>({
        name: this.modelQuickStartKey as StoreStorageKey,
        where: ['project_id', 'IN', projectIds],
        page: 1,
        pageSize: 1000,
      }),
    ]);

    // 组织结果
    const list = data.list.map((element) => {
      return {
        ...element,
        customOrders: customOrdersList.list.filter(
          (order) =>
            (order as CustomOrder & { project_id: number }).project_id ===
            element.id,
        ),
        quickStartList: quickStartList.list.filter(
          (quickStart) =>
            (quickStart as QuickStart & { project_id: number }).project_id ===
            element.id,
        ),
      };
    });
    return {
      list,
      page,
      pageSize,
      total: data.total,
    };
  }

  // info 查询单个
  public async get(id: number): Promise<ProjectModel> {
    const data = await this.getSqlById<ProjectModel>({
      name: this.modelKey as StoreStorageKey,
      join: [
        [
          this.modelWebKey,
          `${this.modelKey}.id`,
          `${this.modelWebKey}.project_id`,
        ],
      ],
      where: [`${this.modelKey}.id`, id],
      select: [
        `${this.modelKey}.*`,
        `${this.modelWebKey}.project_id`,
        `${this.modelWebKey}.webInitInstall`,
        `${this.modelWebKey}.installType`,
        `${this.modelWebKey}.webProjectType`,
        `${this.modelWebKey}.webInitStart`,
        `${this.modelWebKey}.webInitBuild`,
      ],
    });

    const customOrders = await this.querySql<CustomOrder>({
      name: this.modelCustomOrdersKey as StoreStorageKey,
      where: ['project_id', id],
      page: 1,
      pageSize: 1000,
    });

    const quickStartList = await this.querySql<ProjectModel>({
      name: this.modelQuickStartKey as StoreStorageKey,
      where: ['project_id', id],
      page: 1,
      pageSize: 1000,
    });

    return {
      ...data,
      customOrders: customOrders.list,
      quickStartList: quickStartList.list as unknown as QuickStart[],
    } as ProjectModel;
  }

  // info 查询所有项目信息
  public async queryTrayAll() {
    const list = await this.queryAll(false);

    return list.filter((item) => !!item.isTray) as ProjectModel[];
  }

  // info 查询所有项目信息
  public async queryAll(noDetail = true) {
    return (
      await this.query({
        page: 1,
        pageSize: 50000,
        noDetail,
      })
    ).list;
  }

  // info 统计相关
  public async queryBasicsStat(
    filterKey: ProjectFilterKeys,
  ): Promise<BasicsStatResponse> {
    const list = await this.queryAll(false);

    const createFunc = {
      [ProjectFilterKeys.Week]: () => this.nowWeekStat(list).stat,
      [ProjectFilterKeys.Month]: () => this.nowMonthStat(list).stat,
      [ProjectFilterKeys.All]: () => list.length,
    };

    return {
      total: list.length, // info 项目总数
      createTotal: createFunc[filterKey]?.(), // info 对应新增总数
      waitTotal: 0, // todo 代办总数统计 - 未开放
      livenessTotal: 0, // todo 项目活跃度 - 未开发 根据项目埋点进行处理
    };
  }

  // info 本周数据统计
  private nowWeekStat(list: CreateProjectModel[]) {
    const weekTime = +dayjs().startOf('week');

    const newList = list.filter(
      (item) => item.createTime && item.createTime >= weekTime,
    );

    return {
      stat: newList.length,
      list: newList,
    };
  }

  // info 本月数据统计 filters 不传默认当前月
  private nowMonthStat(list: CreateProjectModel[], filters?: MonthFilterProps) {
    const { year, month } = this.getFilterYear(filters);

    const { startNum, endNum } = this.getMonthRange(year, month);

    const newList = list.filter((item) => {
      return (
        item.createTime &&
        item.createTime >= startNum &&
        item.createTime <= endNum
      );
    });

    return {
      stat: newList.length,
      list: newList,
    };
  }

  private getProjectList(): ProjectModel[] {
    const { modelKey } = this;

    return this.getStore<ProjectModel[]>(modelKey) ?? [];
  }
}

// info 默认导出单例模式
export const BasicsProject = new BasicsProjectClass();
