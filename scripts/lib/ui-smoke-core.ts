// UI 冒烟核心：纯函数负责参数解析、快照判定与汇总，供脚本与单测复用

// 有效主题
export type EffectiveTheme = 'light' | 'dark';

// 冒烟主题范围
export type SmokeThemeArg = EffectiveTheme | 'both';

// 面板快照，由页面上下文采集
export interface PanelSnapshot {
  // 面板标识
  id: string;
  // 本次请求主题
  theme: EffectiveTheme;
  // 页面实际主题
  scheme: string;
  // 根节点是否可见
  visible: boolean;
  // 可见文本长度（去空白）
  textLength: number;
  // 可见元素数量
  elementCount: number;
  // 标题文本列表
  headings: string[];
  // 可见测试标识列表（重复即视为同一界面重复渲染）
  testIds?: string[];
  // 文本被裁剪的叶子元素数量（保守统计）
  clippedCount?: number;
  // 根节点实际背景色
  background: string;
  // 根节点实际前景色
  foreground: string;
}

// 单面板判定结果
export interface PanelVerdict {
  // 面板标识
  id: string;
  // 判定主题
  theme: EffectiveTheme;
  // 通过或失败
  status: 'pass' | 'fail';
  // 失败原因
  reasons: string[];
}

// 冒烟汇总状态
export type SmokeStatus = 'pass' | 'fail' | 'skipped';

// 冒烟汇总
export interface SmokeSummary {
  // 汇总状态
  status: SmokeStatus;
  // 面板总数
  total: number;
  // 通过数
  passed: number;
  // 失败数
  failed: number;
  // 失败或跳过原因
  reasons: string[];
}

// 命令行参数
export interface SmokeArgs {
  // 是否附加到已启动实例
  attach: boolean;
  // 主题范围
  theme: SmokeThemeArg;
  // 启动等待超时
  timeoutMs: number;
}

// GUI 探测输入
export interface GuiProbe {
  // 当前平台
  platform: string;
  // 环境变量
  env: Record<string, string | undefined>;
  // Electron 依赖是否存在
  electronPresent: boolean;
}

// 面板文本最小长度，低于则视为空白
const MIN_TEXT_LENGTH = 8;

// 背景透明判定集合
const TRANSPARENT_COLORS = new Set(['', 'transparent', 'rgba(0, 0, 0, 0)']);

// 规范化标题：去空白并转小写
export function normalizeHeading(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

// 查找重复标题，返回原始文本
export function findDuplicateHeadings(headings: string[]): string[] {
  // 规范化标题 -> 原始文本
  const seen = new Map<string, string>();
  // 已确认重复的原始文本
  const duplicates = new Set<string>();
  for (const heading of headings) {
    const key = normalizeHeading(heading);
    if (!key) {
      continue;
    }
    const existing = seen.get(key);
    if (existing !== undefined) {
      duplicates.add(existing);
      continue;
    }
    seen.set(key, heading.trim());
  }
  return [...duplicates];
}

// 查找重复测试标识，返回重复出现的标识
export function findDuplicateTestIds(testIds: string[]): string[] {
  // 标识出现次数
  const counts = new Map<string, number>();
  for (const testId of testIds) {
    const key = testId.trim();
    if (!key) {
      continue;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([testId]) => testId);
}

// 判断颜色是否为空或透明
export function isTransparentColor(color: string): boolean {
  return TRANSPARENT_COLORS.has(color.replace(/\s+/g, ' ').trim().toLowerCase());
}

// 判定单个面板快照
export function evaluatePanelSnapshot(snapshot: PanelSnapshot): PanelVerdict {
  // 失败原因集合
  const reasons: string[] = [];
  if (!snapshot.visible) {
    reasons.push('面板不可见');
  } else if (snapshot.elementCount <= 0) {
    reasons.push('面板无可见元素');
  }
  if (snapshot.textLength < MIN_TEXT_LENGTH) {
    reasons.push('面板内容为空或过少');
  }
  // 重复标题
  const duplicates = findDuplicateHeadings(snapshot.headings);
  if (duplicates.length > 0) {
    reasons.push(`重复标题：${duplicates.join('、')}`);
  }
  // 重复测试标识
  const duplicateTestIds = findDuplicateTestIds(snapshot.testIds ?? []);
  if (duplicateTestIds.length > 0) {
    reasons.push(`重复测试标识：${duplicateTestIds.join('、')}`);
  }
  // 文本裁剪
  if ((snapshot.clippedCount ?? 0) > 0) {
    reasons.push(`文本裁剪：${snapshot.clippedCount} 处`);
  }
  if (snapshot.scheme !== snapshot.theme) {
    reasons.push(`主题不一致：期望 ${snapshot.theme}，实际 ${snapshot.scheme || '未知'}`);
  }
  if (isTransparentColor(snapshot.background)) {
    reasons.push('背景色为空或透明');
  }
  if (isTransparentColor(snapshot.foreground)) {
    reasons.push('前景色为空或透明');
  }
  return {
    id: snapshot.id,
    theme: snapshot.theme,
    status: reasons.length > 0 ? 'fail' : 'pass',
    reasons,
  };
}

// 汇总判定结果，失败优先，其次跳过
export function summarizeVerdicts(verdicts: PanelVerdict[], skipReasons: string[]): SmokeSummary {
  // 失败数
  const failed = verdicts.filter((item) => item.status === 'fail').length;
  // 通过数
  const passed = verdicts.length - failed;
  // 失败原因
  const failureReasons = verdicts
    .filter((item) => item.status === 'fail')
    .map((item) => `${item.id}@${item.theme}: ${item.reasons.join('；')}`);
  // 合并失败与跳过原因
  const reasons = [...failureReasons, ...skipReasons];
  // 状态：失败优先，其次跳过
  const status: SmokeStatus = failed > 0 ? 'fail' : skipReasons.length > 0 ? 'skipped' : 'pass';
  return {
    status,
    total: verdicts.length,
    passed,
    failed,
    reasons,
  };
}

// 解析主题参数
function parseTheme(raw: string | undefined): SmokeThemeArg {
  if (raw === 'light' || raw === 'dark' || raw === 'both') {
    return raw;
  }
  return 'both';
}

// 解析命令行参数，未知项忽略
export function parseSmokeArgs(argv: string[]): SmokeArgs {
  // 是否附加模式
  let attach = false;
  // 主题范围
  let theme: SmokeThemeArg = 'both';
  // 等待超时
  let timeoutMs = 180_000;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--attach') {
      attach = true;
      continue;
    }
    if (arg.startsWith('--theme=')) {
      theme = parseTheme(arg.slice('--theme='.length));
      continue;
    }
    if (arg === '--theme') {
      theme = parseTheme(argv[index + 1]);
      index += 1;
      continue;
    }
    if (arg.startsWith('--timeout=')) {
      // 超时数值
      const value = Number.parseInt(arg.slice('--timeout='.length), 10);
      if (Number.isFinite(value) && value > 0) {
        timeoutMs = value;
      }
    }
  }
  return { attach, theme, timeoutMs };
}

// 展开实际主题轮次
export function resolveThemePasses(theme: SmokeThemeArg): EffectiveTheme[] {
  return theme === 'both' ? ['light', 'dark'] : [theme];
}

// 探测 GUI 不可用原因，返回 null 表示可尝试
export function detectGuiUnavailable(probe: GuiProbe): string | null {
  if (!probe.electronPresent) {
    return '未找到 Electron 运行依赖';
  }
  if (probe.platform === 'linux' && !probe.env.DISPLAY && !probe.env.WAYLAND_DISPLAY) {
    return 'Linux 无 DISPLAY/WAYLAND_DISPLAY';
  }
  if (probe.env.CI === 'true' && probe.env.UI_SMOKE_ALLOW_CI !== '1') {
    return 'CI 环境默认跳过 GUI 冒烟';
  }
  return null;
}
