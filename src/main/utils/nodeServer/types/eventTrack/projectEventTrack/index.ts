/**
 * info 项目数据埋点数据类型集合
 */

export enum EventTrackActionTypes {
  Create = 'CREATE', // info 新增
  Remove = 'REMOVE', // info 删除
  Update = 'UPDATE', // info 修改
  Query = 'QUERY', // info 查询
  InsideRunOrder = 'INSIDE-RUN-ORDER', // info 指令运行
  SystemRunOrder = 'SYSTEM-RUN-ORDER', // info 指令运行
  CustomOrder = 'CUSTOM-ORDER', // info 自定义指令
  Vscode = 'VSCODE', // info 打开vscode
  AndroidStudio = 'ANDROID-STUDIO', // info 打开AndroidStudio
  Cmd = 'CMD', // info 打开cmd终端
  Explorer = 'EXPLORER', // info 打开资源管理器
  Idea = 'IDEA', // info 打开idea
  PowerShell = 'POWERSHELL', // info 打开PowerShell终端
  WeChats = 'WE-CHATS', // info 打开微信开发者工具
  Trae = 'TRAE', // info Trae 编辑器
  Cursor = 'CURSOR', // info 打开 Cursor 编辑器
}

// info 基础数据模型
export type ProjectEventTrackModel = {
  id: string | number;
  projectId: number;
  createTime?: number;
  updateTime?: number;
  actionType: EventTrackActionTypes;
  order?: string; // info 运行指令
};

// info 基础统计回参
export type BasicsProjectEventResponse = {
  total: number;
  createTotal: number;
  updateTotal: number;
};

// info 创建埋点入参
export type CreateProjectEventTrackRequest = Omit<
  ProjectEventTrackModel,
  'id' | 'createTime' | 'updateTime'
>;
