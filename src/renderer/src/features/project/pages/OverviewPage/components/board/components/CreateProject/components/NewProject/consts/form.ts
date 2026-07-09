import { OrderRunStatusKeys } from '../../../../../../../../../../../consts/order';
import { InstallNodeModulesTypeKeys } from '../../../../../../../../../../../consts/projectType/installType';
import { ProjectTypeKeys } from '../../../../../../../../../../../consts/projectType/projectType';
import { WebProjectTypeKeys } from '../../../../../../../../../../../consts/projectType/webProjectType';
import { CustomOrders } from '../../../../../../../../../../../types';

export enum NewProjectFormName {
  RemoteRepoAddress = 'remoteRepoAddress',
  LocalRemoteAddress = 'localRemoteAddress',
  RemotePullStatus = 'remotePullStatus',
}

export type NewProjectFormValues = {
  [NewProjectFormName.RemoteRepoAddress]: string;
  [NewProjectFormName.LocalRemoteAddress]: string;
  [NewProjectFormName.RemotePullStatus]: OrderRunStatusKeys;
};

export enum NewProjectBasicsConfigFormName {
  ProjectName = 'projectName',
  ProjectPath = 'projectPath',
  ProjectType = 'projectType',
  CustomOrders = 'customOrders',
  IsTray = 'isTray',
  IsTop = 'isTop',

  // info 项目类型对应定制化
  WebInitInstall = 'webInitInstall', // desc 是否初始化安装依赖
  WebInitInstallType = 'wenInitInstallType', // desc 依赖安装方式
  WebInitStart = 'webInitStart',
  WebInitBuild = 'webInitBuild',
  WebProjectType = 'webProjectType',
}

export type NewProjectBasicsConfigFormValues = {
  [NewProjectBasicsConfigFormName.ProjectName]: string;
  [NewProjectBasicsConfigFormName.ProjectPath]: string;
  [NewProjectBasicsConfigFormName.IsTray]: boolean;
  [NewProjectBasicsConfigFormName.ProjectType]: ProjectTypeKeys;
  // desc 定制化指令执行 用户自行配置的指令
  [NewProjectBasicsConfigFormName.CustomOrders]: CustomOrders;

  // info 项目类型对应定制化
  // info js项目专属字段
  [NewProjectBasicsConfigFormName.WebInitStart]?: string;
  [NewProjectBasicsConfigFormName.WebInitBuild]?: string;
  [NewProjectBasicsConfigFormName.WebInitInstall]?: boolean;
  [NewProjectBasicsConfigFormName.WebInitInstallType]?: InstallNodeModulesTypeKeys;
  [NewProjectBasicsConfigFormName.WebProjectType]?: WebProjectTypeKeys;
};
