// info 桌面下载中心验收共享类型
// info 单条验收结果
export interface AcceptanceCheck {
  // info 检查项名称
  name: string;
  // info 是否通过
  passed: boolean;
  // info 观测值或失败原因
  detail: string;
  // info 关联证据文件
  evidence: string[];
}

// info 分阶段验收结果
export interface AcceptancePhase {
  // info 阶段名
  name: string;
  // info 阶段状态
  status: 'pass' | 'fail' | 'skipped';
  // info 检查项
  checks: AcceptanceCheck[];
  // info 阶段错误
  error?: string;
}

// info 最终报告
export interface AcceptanceReport {
  // info 开始时间
  startedAt: string;
  // info 结束时间
  finishedAt: string;
  // info 产物目录
  artifactsDir: string;
  // info 主机信息
  host: {
    // info 平台
    platform: string;
    // info Node 版本
    node: string;
  };
  // info 分阶段结果
  phases: AcceptancePhase[];
}

// info 就绪标记结构
export interface ReadyInfo {
  // info 主进程 pid
  pid: number;
  // info CDP 端口
  cdpPort: number;
  // info Inspector 端口
  inspectPort: number;
  // info nodeServer 端口
  servePort: number;
  // info 启动时间
  startedAt: string;
}

// info 截图统计
export interface ScreenshotStats {
  // info 文件路径
  file: string;
  // info 宽高
  width: number;
  // info 高
  height: number;
  // info 通道均值
  channelMeans: number[];
  // info 通道最小值
  channelMins: number[];
  // info 通道最大值
  channelMaxs: number[];
}

// info 应用菜单元数据
export interface ApplicationMenuSnapshot {
  // info 菜单标签
  label: string;
  // info 菜单项角色
  role: string;
  // info 快捷键
  accelerator: string;
  // info 是否启用
  enabled: boolean;
  // info 子菜单
  submenu: ApplicationMenuSnapshot[];
}
