import { StoreStorageKey } from '../../../../consts';

import { ListModel } from '../listModel';
import { ProjectControl } from '../../types/project/controlType';
import { TerminalOpenKeys } from '../../types/project/controlType/terminalOpenTypes';

class ProjectControlModelClass extends ListModel {
  modelKey = StoreStorageKey.ProjectControlStore;

  constructor() {
    super();
    this.init();
  }

  // info 初始化项目全局配置
  public init() {
    const config = this.getProjectControl();

    // info 不存在默认数据 默认生成
    if (!config) {
      const initData: ProjectControl = {
        terminalOpenType: TerminalOpenKeys.InsideStart,
        createTime: +new Date(),
      };

      this.updateProjectControlStore(initData);
    } else {
      // info 检查终端对应参数是否存在
      if (!config.terminalOpenType) {
        this.updateProjectControlStore({
          ...config,
          terminalOpenType: TerminalOpenKeys.InsideStart,
          updateTime: +new Date(),
        });
      }
    }

    return;
  }

  // info 查询项目全局相关配置
  public query(): ProjectControl {
    return this.getProjectControl() as ProjectControl;
  }

  // info 修改项目全局相关配置
  public update(data: Partial<ProjectControl>) {
    const config = this.getProjectControl();

    const newConfig = {
      ...config,
      ...data,
      updateTime: +new Date(),
    } as ProjectControl;

    this.updateProjectControlStore(newConfig);
  }

  //info 全量更新转码任务
  private updateProjectControlStore(projectDatas: ProjectControl) {
    const { modelKey } = this;

    this.setStore<ProjectControl>(modelKey, projectDatas);
  }

  // info 获取所有转码任务
  private getProjectControl(): ProjectControl {
    const { modelKey } = this;

    return this.getStore<ProjectControl>(modelKey) || ({} as ProjectControl);
  }
}

// info 默认导出单例模式
export const ProjectControlModel = new ProjectControlModelClass();
