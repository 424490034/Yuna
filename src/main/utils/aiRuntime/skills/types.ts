// info Skills 管理器专用类型定义
// info 基于 OpenClawSkill 扩展，增加 UI 需要的字段

// info Skills 管理器展示模型
export interface SkillManagerSkill {
  // info 唯一标识（slug）
  slug: string;
  // info 显示名称
  name: string;
  // info 描述
  description: string;
  // info 是否启用（本地偏好）
  enabled: boolean;
  // info 来源：bundled=OpenClaw内置 | managed=预装 | installed=用户安装
  source: 'bundled' | 'installed' | 'managed';
  // info 是否 OpenClaw 内置/预装（由 source 字段推导）
  isBundled: boolean;
  // info 图标
  icon?: string;
  // info 版本号
  version?: string;
  // info 作者
  author?: string;
  // info 安装时间戳
  installedAt?: number;
  // info 是否有可用更新
  hasUpdate?: boolean;
  // info 安装方式
  installMethod?: 'zip' | 'git';
  // info 内容校验和
  checksum: string;
}

// info Skills 管理器列表 API 响应
export interface SkillManagerListResponse {
  // info 继承开关状态
  inheritOpenclaw: boolean;
  // info OpenClaw 内置/预装 Skills（当 inheritOpenclaw=true 时返回）
  bundledSkills: SkillManagerSkill[];
  // info 用户自定义安装的 Skills
  customSkills: SkillManagerSkill[];
}

// info 设置继承开关请求参数
export interface SetInheritRequest {
  // info 是否继承 OpenClaw 内置 Skills
  inherit: boolean;
}

// info 设置 Skill 启用状态请求参数
export interface SetSkillEnabledRequest {
  // info Skill slug
  slug: string;
  // info 启用状态
  enabled: boolean;
}

// info 本地偏好存储结构
export interface SkillLocalPreferences {
  // info 继承 OpenClaw 开关（默认 true）
  inheritOpenclaw: boolean;
  // info 每个 Skill 的本地偏好
  skills: Record<string, SkillLocalPreference>;
}

// info 单个 Skill 的本地偏好
export interface SkillLocalPreference {
  // info 启用/禁用（覆盖 openclaw.json）
  enabled?: boolean;
}
