// 回滚演练的纯逻辑：参数解析、路径布局、模式判定、安全边界与预演计划。
// 本文件不执行任何文件写入或进程启动，便于被 CLI 与单元测试复用。

import path from 'node:path';

// 进程退出码约定
export const EXIT_CODES = Object.freeze({
  ok: 0,
  error: 1,
  usage: 2,
  failed: 3,
  blocked: 4,
});

// 参数错误：由 CLI 映射为退出码 2
export class UsageError extends Error {}

// 运行前置不满足：由 CLI 映射为退出码 4
export class BlockedError extends Error {}

// 玩法标记：参数带值
const VALUE_FLAGS = new Set([
  '--backup',
  '--mode',
  '--expect-version',
  '--expect-bun',
  '--relay-url',
  '--relay-timeout',
  '--report',
  '--bun',
]);

// 玩法标记：布尔开关
const BOOL_FLAGS = new Set(['--apply', '--snapshot', '--verify-only', '--force', '--assume-stopped', '--help']);

// 版本号格式：仅接受 x.y.z
const VERSION_RE = /^\d+\.\d+\.\d+$/;

// 允许的回滚模式
const MODES = new Set(['auto', 'install', 'staging']);

// 默认 relay 探针超时（毫秒）
export const DEFAULT_RELAY_TIMEOUT_MS = 5000;

// 默认 worker 握手超时（毫秒）
export const DEFAULT_HANDSHAKE_TIMEOUT_MS = 120000;

// 关系判断：child 是否位于 parent 内（含自身）
export function isInside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// 解析版本号文本，失败返回 null
export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return VERSION_RE.test(trimmed) ? trimmed : null;
}

// 生成可排序的时间戳片段
export function timestampSlug(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

// 解析命令行参数，未知参数或缺失取值直接抛 UsageError
export function parseRollbackArgs(argv) {
  const options = {
    apply: false,
    snapshot: false,
    verifyOnly: false,
    force: false,
    assumeStopped: false,
    help: false,
    backup: null,
    mode: 'auto',
    expectVersion: null,
    expectBun: null,
    relayUrl: null,
    relayTimeoutMs: DEFAULT_RELAY_TIMEOUT_MS,
    report: null,
    bunPath: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    const eqIndex = raw.indexOf('=');
    const flag = eqIndex >= 0 ? raw.slice(0, eqIndex) : raw;
    const inlineValue = eqIndex >= 0 ? raw.slice(eqIndex + 1) : null;

    if (BOOL_FLAGS.has(flag)) {
      if (inlineValue !== null) throw new UsageError(`${flag} 不接受取值`);
      applyBooleanFlag(options, flag);
      continue;
    }

    if (!VALUE_FLAGS.has(flag)) {
      throw new UsageError(`未知参数: ${raw}`);
    }

    const value = inlineValue !== null ? inlineValue : argv[index + 1];
    if (value === undefined || value === '' || (inlineValue === null && value.startsWith('--'))) {
      throw new UsageError(`${flag} 缺少取值`);
    }
    if (inlineValue === null) index += 1;
    applyValueFlag(options, flag, value);
  }

  validateOptions(options);
  return options;
}

// 应用布尔开关
function applyBooleanFlag(options, flag) {
  if (flag === '--apply') options.apply = true;
  else if (flag === '--snapshot') options.snapshot = true;
  else if (flag === '--verify-only') options.verifyOnly = true;
  else if (flag === '--force') options.force = true;
  else if (flag === '--assume-stopped') options.assumeStopped = true;
  else if (flag === '--help') options.help = true;
}

// 应用带值参数
function applyValueFlag(options, flag, value) {
  if (flag === '--backup') options.backup = value;
  else if (flag === '--mode') options.mode = value;
  else if (flag === '--expect-version') options.expectVersion = value;
  else if (flag === '--expect-bun') options.expectBun = value;
  else if (flag === '--relay-url') options.relayUrl = value;
  else if (flag === '--relay-timeout') options.relayTimeoutMs = Number(value);
  else if (flag === '--report') options.report = value;
  else if (flag === '--bun') options.bunPath = value;
}

// 校验参数组合与取值
function validateOptions(options) {
  if (options.help) return;
  if (options.verifyOnly && (options.apply || options.snapshot)) {
    throw new UsageError('--verify-only 不能与 --apply 或 --snapshot 同时使用');
  }
  if (options.snapshot && !options.backup) {
    throw new UsageError('--snapshot 必须提供 --backup 备份目录');
  }
  if (options.apply && !options.backup) {
    throw new UsageError('--apply 必须提供 --backup 备份目录');
  }
  if (!MODES.has(options.mode)) {
    throw new UsageError('--mode 仅支持 auto/install/staging');
  }
  if (options.expectVersion !== null && !parseVersion(options.expectVersion)) {
    throw new UsageError('--expect-version 必须为 x.y.z');
  }
  if (options.expectBun !== null && !parseVersion(options.expectBun)) {
    throw new UsageError('--expect-bun 必须为 x.y.z');
  }
  if (!Number.isInteger(options.relayTimeoutMs) || options.relayTimeoutMs < 1000 || options.relayTimeoutMs > 120000) {
    throw new UsageError('--relay-timeout 必须为 1000~120000 的整数毫秒');
  }
  if (options.relayUrl !== null) validateRelayUrl(options.relayUrl);
}

// 校验 relay 地址：只允许本机回环 WebSocket，避免 localhost 解析挂起
function validateRelayUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new UsageError('--relay-url 不是合法 URL');
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new UsageError('--relay-url 仅支持 ws:// 或 wss://');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost') {
    throw new UsageError('--relay-url 禁止使用 localhost，请改用 127.0.0.1');
  }
  if (host !== '127.0.0.1' && host !== '[::1]') {
    throw new UsageError('--relay-url 仅允许本机回环地址 127.0.0.1 或 [::1]');
  }
}

// 根据仓库根目录与平台生成全部目标路径
export function resolveLayout(appRoot, platform = process.platform, arch = process.arch) {
  const platformKey = `${platform}-${arch}`;
  const bunName = platform === 'win32' ? 'bun.exe' : 'bun';
  const bunDir = path.join(appRoot, 'resources', 'binaries', platformKey);
  const pocDir = path.join(appRoot, 'build', 'ide-tool-poc');
  return {
    appRoot,
    platformKey,
    bunName,
    resourcesIde: path.join(appRoot, 'resources', 'ide'),
    ideDist: path.join(appRoot, 'build', 'ide', 'dist'),
    ideVendor: path.join(appRoot, 'build', 'ide', 'vendor'),
    bunDir,
    bunExe: path.join(bunDir, bunName),
    bunVersionFile: path.join(bunDir, '.bun-version'),
    pocDir,
    pocManifest: path.join(pocDir, 'package.json'),
    pocLock: path.join(pocDir, 'bun.lock'),
  };
}

// 根据备份根目录生成备份布局
export function resolveBackupLayout(backupRoot, bunName = process.platform === 'win32' ? 'bun.exe' : 'bun') {
  return {
    root: backupRoot,
    manifest: path.join(backupRoot, 'manifest.json'),
    resourcesIde: path.join(backupRoot, 'resources-ide'),
    ideDist: path.join(backupRoot, 'ide-dist'),
    ideVendor: path.join(backupRoot, 'ide-vendor'),
    bunDir: path.join(backupRoot, 'bun'),
    bunExeName: bunName,
    bunVersionFile: path.join(backupRoot, 'bun', '.bun-version'),
    pocDir: path.join(backupRoot, 'poc'),
    pocManifest: path.join(backupRoot, 'poc', 'package.json'),
    pocLock: path.join(backupRoot, 'poc', 'bun.lock'),
    reportsDir: path.join(backupRoot, 'reports'),
  };
}

// 备份目录不得与目标目录重叠，避免复制时递归自吞
export function assertBackupSeparate(backupRoot, layout) {
  const targets = [
    layout.resourcesIde,
    layout.ideDist,
    layout.ideVendor,
    layout.bunDir,
    layout.pocDir,
  ];
  for (const target of targets) {
    if (isInside(target, backupRoot)) {
      throw new BlockedError(`备份目录不能位于回滚目标内: ${target}`);
    }
  }
  if (path.resolve(backupRoot) === path.resolve(layout.appRoot)) {
    throw new BlockedError('备份目录不能等于仓库根目录');
  }
  for (const dir of ['src', 'docs', '.git']) {
    if (isInside(path.join(layout.appRoot, dir), backupRoot)) {
      throw new BlockedError(`备份目录禁止位于 ${dir}/ 内: ${backupRoot}`);
    }
  }
}

// 只允许回滚这些明确目标，任何其他路径一律拒绝
export function assertAllowedTarget(target, layout) {
  const resolved = path.resolve(target);
  const allowed = [
    layout.resourcesIde,
    layout.ideDist,
    layout.ideVendor,
    layout.bunExe,
    layout.bunVersionFile,
    layout.pocManifest,
    layout.pocLock,
  ].map((item) => path.resolve(item));
  if (!allowed.includes(resolved)) {
    throw new BlockedError(`拒绝写入非白名单路径: ${resolved}`);
  }
}

// 根据现有产物判断候选模式；存在性判断由调用方注入，保持本文件纯逻辑
export function detectSnapshotMode(layout, pathExists) {
  if (pathExists(layout.resourcesIde)) return 'install';
  if (pathExists(layout.ideDist)) return 'staging';
  throw new BlockedError('未找到 resources/ide 或 build/ide/dist，无法判定回滚模式');
}

// 为预演输出生成 6 步动作与校验点（不触碰文件系统）
export function buildDrillPlan({ layout, backupRoot, mode, options }) {
  const backupLabel = backupRoot ? path.resolve(backupRoot) : '（未提供 --backup，仅预演）';
  return {
    header: {
      action: options.snapshot ? 'snapshot' : options.verifyOnly ? 'verify-only' : 'rollback',
      apply: options.apply,
      mode,
      appRoot: layout.appRoot,
      platformKey: layout.platformKey,
      backupRoot: backupLabel,
    },
    steps: [
      {
        id: 'stop-app',
        title: '停止应用',
        actions: [
          '人工退出 Yuna 主窗口与后台 IDE worker',
          '脚本检测 yuna 进程，检测到则中止回滚（退出码 4）',
        ],
        checkpoints: ['无 yuna 进程残留'],
      },
      {
        id: 'restore-ide',
        title: mode === 'install' ? '还原 resources/ide' : '还原 build/ide/dist + vendor',
        actions:
          mode === 'install'
            ? [`${joinLabel(backupRoot, 'resources-ide')} -> ${layout.resourcesIde}`]
            : [
                `${joinLabel(backupRoot, 'ide-dist')} -> ${layout.ideDist}`,
                `${joinLabel(backupRoot, 'ide-vendor')} -> ${layout.ideVendor}`,
              ],
        checkpoints: ['engine-version.json 版本号与期望一致'],
      },
      {
        id: 'restore-bun',
        title: '还原 bun',
        actions: [
          `${joinLabel(backupRoot, 'bun', layout.bunName)} -> ${layout.bunExe}`,
          `${joinLabel(backupRoot, 'bun', '.bun-version')} -> ${layout.bunVersionFile}`,
        ],
        checkpoints: ['bun --version 与备份版本一致'],
      },
      {
        id: 'restore-poc',
        title: '还原 poc 依赖/版本',
        actions: [
          `${joinLabel(backupRoot, 'poc', 'package.json')} -> ${layout.pocManifest}`,
          `${joinLabel(backupRoot, 'poc', 'bun.lock')} -> ${layout.pocLock}`,
        ],
        checkpoints: ['poc package.json 引擎版本已回退'],
      },
      {
        id: 'restart-verify',
        title: '重启校验',
        actions: [
          '离线校验：worker ready + ping、engine-version、bun 版本',
          '如需 relay /ext 探针，提供 --relay-url 后执行',
          '人工重启应用后可用 --verify-only 复验',
        ],
        checkpoints: ['worker handshake 通过', 'relay /ext 可连接（提供 --relay-url 时）'],
      },
      {
        id: 'record-result',
        title: '记录结果',
        actions: [options.apply || options.verifyOnly ? '写入 JSON 报告' : '仅打印报告计划，不落盘'],
        checkpoints: ['报告包含每一步状态与校验点结果'],
      },
    ],
  };
}

// 生成备份内某个相对路径的展示文本；无备份时退化为相对片段
function joinLabel(backupRoot, ...segments) {
  return backupRoot ? path.join(path.resolve(backupRoot), ...segments) : path.join('<backup>', ...segments);
}

// 将计划渲染为便于阅读的预演文本
export function renderPlan(plan) {
  const lines = [];
  const { header, steps } = plan;
  lines.push(`[rollback-drill] 动作: ${header.action}${header.apply ? '（--apply 已开启）' : '（dry-run，不落盘）'}`);
  lines.push(`[rollback-drill] 仓库: ${header.appRoot}`);
  lines.push(`[rollback-drill] 平台: ${header.platformKey}`);
  lines.push(`[rollback-drill] 目标模式: ${header.mode}`);
  lines.push(`[rollback-drill] 备份: ${header.backupRoot}`);
  lines.push('[rollback-drill] 6 步演练：');
  steps.forEach((step, index) => {
    lines.push(`  ${index + 1}. ${step.title} [${step.id}]`);
    step.actions.forEach((action) => lines.push(`     - ${action}`));
    step.checkpoints.forEach((item) => lines.push(`     校验: ${item}`));
  });
  lines.push('[rollback-drill] 校验点：engine-version / worker handshake / relay /ext / bun version');
  return `${lines.join('\n')}\n`;
}
