// worker staging 验证的纯逻辑：参数解析、帧解析、断点归类与证据渲染
// 只承载无副作用逻辑，进程、网络与文件操作全部留在 verify-worker-staging.ts

import { EXPECTED_ENGINE_VERSION } from '../../src/main/utils/ai/tools/ide/engineVersion.generated';

/** 默认验证目标版本（派生自唯一版本来源，避免多点硬编码漂移） */
export const DEFAULT_TARGET_VERSION = EXPECTED_ENGINE_VERSION;

/** 默认阻断探测版本（null 表示跳过；19.1.0 发布缺陷已由后续稳定版覆盖） */
export const DEFAULT_PROBE_VERSION: string | null = null;

/** 默认回退验证版本（生产 pin） */
export const DEFAULT_FALLBACK_VERSION = '18.20.2';

/** 单个验证阶段状态 */
export type StageStatus = 'pass' | 'fail' | 'blocked' | 'skipped';

/** 版本号校验：只接受 x.y.z */
const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** 单一 addon 交付约定的起始版本（此版本起仅允许 pi_natives.<tag>.node） */
const SINGLE_ADDON_MIN_VERSION = '19.4.1';

/** 单一 addon 主文件校验结果 */
export interface LeafAddonCheck {
  /** 是否符合约定 */
  ok: boolean;
  /** 期望文件名 */
  expected: string;
  /** 实际文件名 */
  actual: string;
  /** 失败说明 */
  message: string;
}

/**
 * 解析三段版本号
 * @param version 版本值
 * @returns 版本数字段；非法时返回 null
 */
function parseVersionParts(version: unknown): number[] | null {
  if (typeof version !== 'string') return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * 判断目标版本是否必须使用单一 addon 约定（>= 19.4.1；未知版本按新契约 fail-loud）
 * @param version 版本值
 * @returns 是否要求单一 addon
 */
export function requiresSingleAddon(version: unknown): boolean {
  const parts = parseVersionParts(version);
  if (!parts) return true;
  const minimum = [19, 4, 1];
  for (let index = 0; index < minimum.length; index += 1) {
    if (parts[index] !== minimum[index]) return parts[index] > minimum[index];
  }
  return true;
}

/**
 * 生成平台 leaf 的单一 addon 主文件名
 * @param platform 平台标签（如 win32-x64）
 * @returns 主文件名 pi_natives.<tag>.node
 */
export function expectedLeafAddonFileName(platform: string): string {
  return `pi_natives.${platform}.node`;
}

/**
 * 校验 leaf 主文件命名符合目标版本的 addon 交付约定
 * @param params 平台、清单 main 字段与目标版本
 * @returns 校验结果
 */
export function validateLeafAddonMain(params: {
  platform: string;
  main: string;
  version: string | null;
}): LeafAddonCheck {
  const expected = expectedLeafAddonFileName(params.platform);
  const baseline = `pi_natives.${params.platform}-baseline.node`;
  const modern = `pi_natives.${params.platform}-modern.node`;
  const normalized = typeof params.main === 'string' ? params.main.replace(/\\/g, '/') : '';
  const actual = normalized.split('/').pop() ?? '';
  if (requiresSingleAddon(params.version)) {
    if (actual === expected) {
      return { ok: true, expected, actual, message: '' };
    }
    if (actual === baseline || actual === modern) {
      return {
        ok: false,
        expected,
        actual,
        message: `检测到旧变体残留（${actual}），${SINGLE_ADDON_MIN_VERSION} 起仅允许单一 addon ${expected} 并移除 -baseline/-modern 产物`,
      };
    }
    return {
      ok: false,
      expected,
      actual,
      message: `leaf 主文件 ${actual || '（缺失）'} 不符合单一 addon 约定 ${expected}`,
    };
  }
  if (actual === expected || actual === baseline || actual === modern) {
    return { ok: true, expected, actual, message: '' };
  }
  return {
    ok: false,
    expected,
    actual,
    message: `leaf 主文件 ${actual || '（缺失）'} 不符合 ${SINGLE_ADDON_MIN_VERSION} 前的双变体命名约定（允许 ${expected} / ${baseline} / ${modern}）`,
  };
}

/** 需要取值的参数集合 */
const VALUE_FLAGS = new Set([
  '--version',
  '--probe',
  '--fallback',
  '--staging',
  '--bun',
  '--evidence',
]);

/** CLI 选项 */
export interface VerifyWorkerOptions {
  /** 主验证版本 */
  targetVersion: string;
  /** 阻断探测版本，null 表示跳过 */
  probeVersion: string | null;
  /** 回退验证版本，null 表示跳过 */
  fallbackVersion: string | null;
  /** staging 根目录，null 表示系统临时目录 */
  stagingRoot: string | null;
  /** Bun 可执行文件，null 表示自动探测 */
  bunPath: string | null;
  /** 证据输出目录，null 表示只打印 */
  evidenceDir: string | null;
  /** 失败时保留 staging */
  keepStaging: boolean;
  /** 打印帮助 */
  help: boolean;
}

/** 单个阶段结果 */
export interface StageResult {
  /** 阶段名 */
  name: string;
  /** 结果状态 */
  status: StageStatus;
  /** 结果说明（已脱敏） */
  detail: string;
}

/** 握手摘要 */
export interface HandshakeSummary {
  /** worker 上报版本 */
  version: string;
  /** 工具清单 */
  tools: string[];
  /** ping 往返是否成功 */
  pingOk: boolean;
}

/** 原生 addon 摘要 */
export interface NativeSummary {
  /** 检测到的 pi-natives 包 */
  packages: string[];
  /** hashline 哈希样例 */
  hash: string;
  /** diff 变更段数 */
  diffCount: number;
}

/** 回退验证摘要 */
export interface FallbackSummary {
  /** 版本 */
  version: string;
  /** 握手版本 */
  handshakeVersion: string;
  /** ping 是否成功 */
  pingOk: boolean;
}

/** 阻断探测摘要 */
export interface ProbeSummary {
  /** 探测版本 */
  version: string;
  /** 结果状态 */
  status: StageStatus;
  /** 首个断点（已归类） */
  firstBreakpoint: string;
  /** 首行错误（已截断） */
  message: string;
}

/** 整次验证报告 */
export interface VerificationReport {
  /** 生成时间（UTC ISO） */
  generatedAt: string;
  /** 运行时平台 */
  platform: string;
  /** Bun 版本 */
  bunVersion: string;
  /** 主验证版本 */
  targetVersion: string;
  /** 主验证阶段 */
  stages: StageResult[];
  /** 握手摘要 */
  handshake: HandshakeSummary | null;
  /** 原生 addon 摘要 */
  native: NativeSummary | null;
  /** 回退摘要 */
  fallback: FallbackSummary | null;
  /** 阻断探测摘要 */
  probe: ProbeSummary | null;
}

/** worker 输出帧（仅取验证所需字段） */
export interface WorkerFrame {
  /** 帧类型 */
  type?: string;
  /** 消息 id */
  id?: number;
  /** worker 版本 */
  ideToolVersion?: string;
  /** 工具清单 */
  tools?: string[];
  /** 是否存在 pong */
  pong?: boolean;
  /** 错误码 */
  code?: string;
  /** 错误消息 */
  message?: string;
}

/** 解析命令行参数（未知参数直接抛错，避免静默忽略） */
export function parseVerifyArgs(argv: readonly string[]): VerifyWorkerOptions {
  const options: VerifyWorkerOptions = {
    targetVersion: DEFAULT_TARGET_VERSION,
    probeVersion: DEFAULT_PROBE_VERSION,
    fallbackVersion: DEFAULT_FALLBACK_VERSION,
    stagingRoot: null,
    bunPath: null,
    evidenceDir: null,
    keepStaging: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--keep-staging') {
      options.keepStaging = true;
      continue;
    }
    if (arg === '--no-probe') {
      options.probeVersion = null;
      continue;
    }
    if (arg === '--no-fallback') {
      options.fallbackVersion = null;
      continue;
    }
    if (!VALUE_FLAGS.has(arg)) throw new Error(`未知参数: ${arg}`);
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`参数 ${arg} 缺少值`);
    if (arg === '--version') {
      options.targetVersion = readVersion(arg, value);
    } else if (arg === '--probe') {
      options.probeVersion = readVersion(arg, value);
    } else if (arg === '--fallback') {
      options.fallbackVersion = readVersion(arg, value);
    } else if (arg === '--staging') {
      options.stagingRoot = value;
    } else if (arg === '--bun') {
      options.bunPath = value;
    } else if (arg === '--evidence') {
      options.evidenceDir = value;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
    index += 1;
  }
  return options;
}

/** 读取并校验版本号 */
function readVersion(flag: string, value: string): string {
  if (!VERSION_RE.test(value)) throw new Error(`${flag} 版本号非法: ${value}`);
  return value;
}

/** 逐行解析 JSONL 帧；空行与非对象行忽略 */
export function parseWorkerFrames(text: string): WorkerFrame[] {
  const frames: WorkerFrame[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || !line.startsWith('{')) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        frames.push(parsed as WorkerFrame);
      }
    } catch {
      continue;
    }
  }
  return frames;
}

/** 从帧序列提取 ready + ping 结果 */
export function collectHandshake(frames: readonly WorkerFrame[]): HandshakeSummary | null {
  const ready = frames.find((frame) => frame.type === 'ready');
  if (!ready || typeof ready.ideToolVersion !== 'string' || !Array.isArray(ready.tools)) return null;
  const pingOk = frames.some(
    (frame) => frame.type === 'ok' && frame.id === 1 && frame.pong !== false,
  );
  const tools = ready.tools.filter((tool): tool is string => typeof tool === 'string');
  return { version: ready.ideToolVersion, tools, pingOk };
}

/** 归类首个断点：只输出稳定标识，不携带本机路径 */
export function classifyFirstBreakpoint(message: string): string {
  if (message.includes('browser-relay/extension/messages')) {
    return 'browser-relay/extension/messages 发布包缺失';
  }
  if (message.includes('NODE_MODULE_VERSION') || message.includes('was compiled against')) {
    return 'pi-natives ABI 不匹配';
  }
  if (message.includes('pi-natives') || message.includes('pi_natives')) {
    return 'pi-natives addon 加载失败';
  }
  if (message.includes('Cannot find module') || message.includes('Could not resolve')) {
    return '依赖入口解析失败';
  }
  return '未归类失败';
}

/** 取首行错误并截断，便于证据展示 */
export function firstErrorLine(stderr: string): string {
  const line = stderr
    .split(/\r?\n/)
    .map((value) => value.trim())
    .find((value) => value.startsWith('error') || value.includes('Error'));
  return (line ?? stderr.trim()).slice(0, 240);
}

/** 渲染 Markdown 证据（不包含 staging 绝对路径） */
export function renderEvidence(report: VerificationReport): string {
  const lines: string[] = [];
  lines.push('# P3-01：worker staging 构建与兼容验证');
  lines.push('');
  lines.push('> 由 `scripts/verify-worker-staging.ts` 生成；staging 位于系统临时目录，不进入仓库。');
  lines.push('');
  lines.push('## 1. 环境');
  lines.push('');
  lines.push('| 项 | 值 |');
  lines.push('|---|---|');
  lines.push(`| 平台 | ${report.platform} |`);
  lines.push(`| Bun | ${report.bunVersion} |`);
  lines.push(`| 生成时间 | ${report.generatedAt} |`);
  lines.push(`| 主验证版本 | ${report.targetVersion} |`);
  lines.push('');
  lines.push('## 2. 主验证阶段');
  lines.push('');
  lines.push('| 阶段 | 状态 | 说明 |');
  lines.push('|---|---|---|');
  for (const stage of report.stages) {
    lines.push(`| ${stage.name} | ${stage.status} | ${stage.detail} |`);
  }
  lines.push('');
  if (report.handshake) {
    lines.push('## 3. 握手与 RPC');
    lines.push('');
    lines.push(`- 版本：${report.handshake.version}`);
    lines.push(`- ping：${report.handshake.pingOk ? '通过' : '失败'}`);
    lines.push(`- 工具数：${report.handshake.tools.length}`);
    lines.push(`- 工具：${report.handshake.tools.join(',')}`);
    lines.push('');
  }
  if (report.native) {
    lines.push('## 4. pi-natives');
    lines.push('');
    lines.push(`- 包：${report.native.packages.join(',')}`);
    lines.push(`- hashline 哈希：${report.native.hash}`);
    lines.push(`- diff 变更段数：${report.native.diffCount}`);
    lines.push('');
  }
  if (report.fallback) {
    lines.push('## 5. 回退验证');
    lines.push('');
    lines.push(`- 版本：${report.fallback.version}`);
    lines.push(`- 握手版本：${report.fallback.handshakeVersion}`);
    lines.push(`- ping：${report.fallback.pingOk ? '通过' : '失败'}`);
    lines.push('');
  }
  if (report.probe) {
    lines.push('## 6. 阻断探测');
    lines.push('');
    lines.push(`- 版本：${report.probe.version}`);
    lines.push(`- 状态：${report.probe.status}`);
    lines.push(`- 首个断点：${report.probe.firstBreakpoint}`);
    lines.push(`- 错误：${report.probe.message}`);
    lines.push('');
  }
  lines.push('## 7. 说明');
  lines.push('');
  lines.push('- staging 采用源码镜像，保留 `worker` 对 `aiRuntime/ide/browser/v2` 与 `shared` 的相对路径。');
  lines.push('- 生产 `scripts/bundle-ide-tool.mjs` 仍按扁平 staging 拷贝，未包含上述兄弟目录；重建生产 worker 前需补齐，否则会报模块解析失败。');
  lines.push('- 本次未改动生产 `build/ide` pin、lock 文件或任何构建产物。');
  lines.push('');
  lines.push('## 8. 复现');
  lines.push('');
  lines.push('```powershell');
  lines.push('pnpm verify:worker-staging -- --bun <path-to-bun-1.4.5>');
  lines.push('```');
  lines.push('');
  return `${lines.join('\n')}\n`;
}
