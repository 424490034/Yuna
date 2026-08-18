export type LnkFiles = {
  lnkPath: string;
  name?: string;
  iconPath: string;
  id: string;
  targetPath: string;
  // 扫描缓存中记录 .lnk 修改时间，用于增量 diff（渲染模型忽略此字段）
  mtimeMs?: number;
  // 来源标识（渲染层据此区分桌面快捷方式与开始菜单应用；旧缓存可能缺失）
  source?: ScanSourceId;
};

export type DesktopLnkModel = {
  createTime?: number;
  updateTime?: number;
  lnkFiles: LnkFiles[];
  loading: boolean;
};

export type DesktopTrayLnkModel = {
  createTime?: number;
  updateTime?: number;
  lnkFiles?: LnkFiles[];
  loading: boolean;
};

// 桌面应用扫描来源标识
export type ScanSourceId =
  | 'userDesktop'
  | 'publicDesktop'
  | 'userStartMenu'
  | 'publicStartMenu';

// 扫描来源：目录 + 递归深度（0 = 仅当前目录顶层）
export type ScanSource = {
  id: ScanSourceId;
  dir: string;
  depth: number;
};

// 扫描到的 .lnk 条目（path + 修改时间，用于签名比对；source 标注来源）
export type ScanEntry = {
  path: string;
  mtimeMs: number;
  source: ScanSourceId;
};

// 扫描签名缓存（electron-store 持久化，二次启动免重复扫描）
export type ScanCacheModel = {
  signature: string;
  lnkFiles: LnkFiles[];
  updatedAt: number;
};

// 扫描进度状态（IPC 推送 / BootScreen 展示）
export type ScanProgressState = {
  status: 'idle' | 'running' | 'done' | 'error';
  phase: 'scan' | 'icon';
  done: number;
  total: number;
  percent: number;
  currentName: string;
  error?: string;
};

// 增量 diff 结果：新增 + 变更重新解析 / 未变化复用 / 删除剔除
export type LnkDiffResult = {
  toProcess: LnkFiles[];
  reused: LnkFiles[];
  removedPaths: string[];
};
