// info 内置工具设置面板类型定义

// info 内置工具卡片数据（来自 BUILTIN_SERVER_DEFS + builtinSettings）
export interface BuiltinToolCard {
  // info 稳定标识（builtin.*）
  builtinId: string;
  // info 工具命名空间名
  name: string;
  // info 展示名
  displayName: string;
  // info 描述
  description: string;
  // info 是否默认自动连接
  autoStart: boolean;
  // info 配置字段清单（来自 builtinSettings 映射，空表示无配置项）
  configFields: BuiltinConfigField[];
  // info 是否展示启用/停用开关（按需内置 server）
  enableSwitch?: boolean;
}

// info 内置工具配置字段定义
export interface BuiltinConfigField {
  // info 字段键（settings 内唯一，如 braveSearch.apiKey）
  key: string;
  // info 展示标签 i18n key
  labelKey: string;
  // info 展示标签文本覆盖（优先于 labelKey，如动态 provider 名）
  labelOverride?: string;
  // info 字段类型（文本/数字/开关/列表）
  kind: 'text' | 'number' | 'switch' | 'list';
  // info 是否敏感值（脱敏展示）
  secret?: boolean;
}

// info 内置设置响应体（对应主进程 BuiltinMcpSettings）
export type BuiltinSettingsPayload = Record<string, unknown>;

// info 编辑抽屉目标（卡片 id + 字段清单 + 当前值）
export interface DrawerEditTarget {
  // info 卡片唯一 id（含网页搜索源卡）
  cardId: string;
  // info 抽屉标题
  title: string;
  // info 待编辑字段
  fields: BuiltinConfigField[];
  // info 当前值快照（key → 值）
  values: Record<string, unknown>;
}
