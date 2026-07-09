import { ShortcutStartMap } from './ShortcutStartMap';

export enum ShortcutSourceType {
  System = 'SYSTEM',
  YuanPlatform = 'YUAN-PLATFORM',
}

export type ShortcutSqlModel = {
  // info 自增id
  id: number;
  // info 外部应用/内部应用
  type: ShortcutSourceType;
  // info 全局注册/软件内注册
  global: number;
  // info 是否禁用
  open: number;
  // info 快捷键标识或者exe路径
  name: ShortcutStartMap | string;
  // info 注册快捷键状态 1为成功
  registerStatus?: number;
  // info 注册快捷键
  shortcut: string;
  // info 联动自启动 1为启用 0为禁用
  autoStart: number;
  // info 联动启动次数 默认为1
  autoStartCount: number;
  // info 最后修改时间
  updateTime?: number;
  // info 创建时间
  createTime?: number;
};

export type InsertShortcutSqlData = Omit<
  ShortcutSqlModel,
  'id' | 'updateTime' | 'createTime'
>;

export type EditShortcutSqlData = Partial<
  Omit<ShortcutSqlModel, 'id' | 'updateTime' | 'createTime'>
> & {
  id: number;
};
