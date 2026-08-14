import { ShortcutStartMap } from './ShortcutStartMap';

export enum ShortcutSourceType {
  System = 'SYSTEM',
  YuanPlatform = 'YUNA-PLATFORM',
}

// info 旧版本枚举值 → 新枚举值归一化映射（兼容老用户已持久化的数据）
const LEGACY_SOURCE_TYPE_MAP: Record<string, ShortcutSourceType> = {
  'YUAN-PLATFORM': ShortcutSourceType.YuanPlatform,
};

const LEGACY_START_MAP: Record<string, ShortcutStartMap> = {
  'YUAN-MAX-OR-MIN': ShortcutStartMap.YuanMaxOrMin,
  'YUAN-FULL-SCREEN': ShortcutStartMap.YuanFullScreen,
};

// info 归一化 type：将旧值 'YUAN-PLATFORM' 映射为新值
export const normalizeShortcutSourceType = (
  type: string,
): ShortcutSourceType => {
  return LEGACY_SOURCE_TYPE_MAP[type] ?? (type as ShortcutSourceType);
};

// info 归一化 name：将旧值 'YUAN-*' 映射为新值
export const normalizeShortcutStartMap = (name: string): string => {
  return LEGACY_START_MAP[name] ?? name;
};

// info 生成 type 兼容查询值：新值查询时同时匹配旧值（用于 SQL IN 查询）
export const getShortcutTypeQueryValues = (
  type: ShortcutSourceType,
): string | string[] => {
  const legacyType = Object.entries(LEGACY_SOURCE_TYPE_MAP).find(
    ([, value]) => value === type,
  )?.[0];

  return legacyType ? [type, legacyType] : type;
};

// info 生成 name 兼容查询值：新值查询时同时匹配旧值（用于 SQL IN 查询）
export const getShortcutNameQueryValues = (name: string): string | string[] => {
  const legacyName = Object.entries(LEGACY_START_MAP).find(
    ([, value]) => value === name,
  )?.[0];

  return legacyName ? [name, legacyName] : name;
};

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
