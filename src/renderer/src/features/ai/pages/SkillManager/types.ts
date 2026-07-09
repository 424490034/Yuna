// info SkillManager 页面 UI 类型定义

// info 内部视图切换
export type SkillViewTab = 'market' | 'installed';

// info 已安装 Skill 筛选
export type InstalledFilter = 'all' | 'enabled' | 'hasUpdate' | 'managed';

// info 市场 Skill 条目（UI 层，适配市场展示）
export interface MarketSkillEntry {
  // info Skill slug（owner__repo 格式）
  slug: string;
  // info Skill 名称
  name: string;
  // info Skill 描述
  description: string;
  // info 作者
  author: string;
  // info 标签列表
  tags: string[];
  // info 最新版本
  version: string;
  // info 安装数
  installCount: number;
  // info 缩略图 URL
  icon?: string;
  // info 是否已安装
  installed: boolean;
  // info 安装来源信息
  source: {
    // info GitHub owner
    owner: string;
    // info GitHub repo
    repo: string;
    // info 分支
    ref?: string;
  };
}

// info 安装进度事件
export interface InstallProgress {
  // info 进度阶段
  stage: 'downloading' | 'extracting' | 'verifying' | 'registering' | 'done' | 'error';
  // info 进度百分比（0-100）
  progress: number;
  // info 错误信息（仅 error 阶段）
  error?: string;
}

// info 安装状态映射
export type InstallingMap = Record<string, InstallProgress>;
