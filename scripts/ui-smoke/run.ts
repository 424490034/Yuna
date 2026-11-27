// Electron/CDP 新面板冒烟入口：可附加调试实例或自行启动，无 GUI 时明确 skipped
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  detectGuiUnavailable,
  evaluatePanelSnapshot,
  parseSmokeArgs,
  resolveThemePasses,
  summarizeVerdicts,
  type PanelVerdict,
  type PanelSnapshot,
  type SmokeSummary,
} from '../lib/ui-smoke-core';
import {
  PANEL_SPECS,
  capturePanel,
  cleanupPanel,
  ensureTheme,
  preparePanel,
  readStoredColorMode,
  restoreColorMode,
  waitForSelector,
  type CdpClient,
  type PanelPrepareContext,
  type PanelSpec,
} from './panel-checks';
import { ensureSmokeFixtures } from './fixtures';
import { EXTENDED_PANEL_SPECS } from './extended-panels';
import { collectPanelExtras, type PanelExtrasResult } from './panel-extras';
import {
  CACHE_DIR,
  READY_FILE,
  killTree as killTreeRaw,
  sleep,
  waitPortFree as waitPortFreeRaw,
  waitReady as waitReadyRaw,
} from '../cdp-e2e/lib.mjs';
import { connectCdp as connectCdpRaw } from '../cdp-stress/lib/cdp.mjs';

// 无 GUI 或无法实测时保留的可执行步骤
export const EXECUTABLE_STEPS: readonly string[] = [
  'pnpm install --frozen-lockfile --prefer-offline',
  'pnpm run start:debug:ide',
  '等待 node_modules/.cache/yuna-debug/ready-ide.json 生成并包含 cdpPort',
  'pnpm run test:ui:smoke -- --attach --theme=both',
  '无本地 GUI 时可使用 xvfb-run -a pnpm run test:ui:smoke -- --theme=both',
];

// 冒烟结果输出目录
const OUT_DIR = path.join(CACHE_DIR, 'ui-smoke');

// 等待就绪的返回结构
interface ReadyInfo {
  // CDP 端口
  cdpPort?: number;
}

// 等待端口释放
const waitPortFree = waitPortFreeRaw as (port: number, maxMs?: number) => Promise<void>;

// 等待调试实例就绪
const waitReady = waitReadyRaw as (child: ChildProcess, maxMs?: number) => Promise<ReadyInfo>;

// 结束进程树
const killTree = killTreeRaw as (pid?: number) => void;

// 连接 CDP
const connectCdp = connectCdpRaw as unknown as (port: number) => Promise<CdpClient>;

// 单面板采集记录
interface CaptureRecord {
  // 面板标识
  id: string;
  // 主题
  theme: PanelSnapshot['theme'];
  // 快照
  snapshot: PanelSnapshot;
  // 截图路径
  screenshot: string | null;
  // 扩展面附加校验结果
  extras?: PanelExtrasResult;
}

// 可选面跳过记录（不参与整体状态判定）
interface SkippedPanel {
  // 面板标识
  id: string;
  // 主题
  theme: PanelSnapshot['theme'];
  // 跳过原因
  reason: string;
}

// 冒烟报告
interface SmokeReport {
  // 生成时间
  generatedAt: string;
  // 运行参数
  args: ReturnType<typeof parseSmokeArgs>;
  // 汇总状态
  status: SmokeSummary['status'];
  // 汇总
  summary: SmokeSummary;
  // 面板判定
  verdicts: PanelVerdict[];
  // 快照记录
  captures: CaptureRecord[];
  // 可选面跳过记录（需实机触发的面）
  skipped: SkippedPanel[];
  // 本次覆盖的扩展面标签
  coveredChecks: string[];
  // 跳过原因
  skipReasons: string[];
  // 可执行步骤
  executableSteps: readonly string[];
}

// 错误信息转字符串
function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 判断是否 CDP/进程传输错误，此类错误按 Electron 崩溃处理为 skipped
function isTransportError(error: unknown): boolean {
  const message = toMessage(error);
  return /CDP|WebSocket|ECONNREFUSED|ECONNRESET|Target closed|连接已断开/i.test(message);
}

// 读取就绪文件端口
function readReadyPort(): number | null {
  // 环境变量优先
  const envPort = Number.parseInt(process.env.UI_SMOKE_CDP_PORT ?? '', 10);
  if (Number.isFinite(envPort) && envPort > 0) {
    return envPort;
  }
  if (!fs.existsSync(READY_FILE)) {
    return null;
  }
  try {
    // 解析就绪文件
    const parsed: unknown = JSON.parse(fs.readFileSync(READY_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    // 读取 cdpPort
    const cdpPort = (parsed as Record<string, unknown>).cdpPort;
    return typeof cdpPort === 'number' && cdpPort > 0 ? cdpPort : null;
  } catch {
    return null;
  }
}

// 启动与 start:debug:ide 等价的调试实例
async function launchDebugIde(): Promise<ChildProcess> {
  await waitPortFree(3000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(READY_FILE, { force: true });
  // 启动日志
  const logFd = fs.openSync(path.join(OUT_DIR, 'vite.log'), 'a');
  // 调试实例子进程
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      YUNA_DEBUG_CDP_PORT: '9223',
      YUNA_DEBUG_INSPECT_PORT: '9230',
      YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide',
      YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
      YUNA_DEBUG_STARTUP: 'ide',
    },
    stdio: ['ignore', logFd, logFd],
  });
  return child;
}

// 探测本地 GUI 是否可用
function detectLocalGuiUnavailable(): string | null {
  return detectGuiUnavailable({
    platform: process.platform,
    env: process.env,
    electronPresent: fs.existsSync(path.join(process.cwd(), 'node_modules', 'electron', 'package.json')),
  });
}

// 保存截图，失败不影响判定
async function saveScreenshot(
  cdp: CdpClient,
  spec: PanelSpec,
  theme: string,
): Promise<string | null> {
  if (!cdp.screenshot) {
    return null;
  }
  try {
    // 等待两帧，确保面板切换后的画面已合成
    await cdp.evalJs(
      `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
      5000,
    );
    // 截图字节
    const buffer = await cdp.screenshot();
    // 截图路径
    const file = path.join(OUT_DIR, `panel-${spec.id}-${theme}.png`);
    fs.writeFileSync(file, buffer);
    return file;
  } catch {
    return null;
  }
}

// 读取页面原始工作区根
async function readWorkspaceRoot(cdp: CdpClient): Promise<string> {
  const value = await cdp.evalJs(
    `(() => window.__yunaExtSyncDebug?.app?.getWorkspaceRoot?.() ?? '')()`,
  );
  return typeof value === 'string' ? value : '';
}

// 还原页面原始工作区
async function restoreWorkspaceRoot(cdp: CdpClient, root: string): Promise<void> {
  if (!root) {
    return;
  }
  await cdp.evalJs(`(async () => {
    const debug = window.__yunaExtSyncDebug;
    if (!debug || !debug.app) {
      return false;
    }
    if (debug.app.getWorkspaceRoot() === ${JSON.stringify(root)}) {
      return true;
    }
    return debug.app.openWorkspace(${JSON.stringify(root)});
  })()`);
}

// 写入报告文件
function writeReport(report: SmokeReport): string {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // 报告路径
  const file = path.join(OUT_DIR, 'report.json');
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  return file;
}

// 主流程
async function main(): Promise<void> {
  // 命令参数
  const args = parseSmokeArgs(process.argv.slice(2));
  // 面板判定
  const verdicts: PanelVerdict[] = [];
  // 快照记录
  const captures: CaptureRecord[] = [];
  // 可选面跳过记录
  const skipped: SkippedPanel[] = [];
  // 已覆盖的扩展面标签
  const coveredChecks = new Set<string>();
  // 基础与扩展面板合并执行
  const allSpecs: readonly PanelSpec[] = [...PANEL_SPECS, ...EXTENDED_PANEL_SPECS];
  // 跳过原因
  const skipReasons: string[] = [];
  // 子进程
  let child: ChildProcess | null = null;
  // CDP 客户端
  let cdp: CdpClient | null = null;
  // 当前阶段，用于区分启动失败与面板失败
  let phase: 'launch' | 'run' = 'launch';
  // 原始主题模式
  let originalMode = 'system';
  // 原始工作区根
  let originalWorkspace = '';
  // 编辑器类面板夹具
  let prepareContext: PanelPrepareContext | null = null;
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    // 本地夹具（工作区 + 大文本预览文件）
    const fixtures = ensureSmokeFixtures(OUT_DIR);
    prepareContext = {
      workspaceRoot: fixtures.workspaceRoot,
      previewFileAbs: fixtures.previewFileAbs,
    };
    if (!args.attach) {
      // GUI 探测原因
      const guiReason = detectLocalGuiUnavailable();
      if (guiReason) {
        skipReasons.push(`${guiReason}；可在带 GUI 的环境按步骤执行`);
      }
    }
    if (skipReasons.length === 0) {
      // 调试实例端口
      let port: number | null = null;
      if (args.attach) {
        port = readReadyPort();
        if (!port) {
          skipReasons.push('未找到就绪的调试实例，请先执行 start:debug:ide');
        }
      } else {
        child = await launchDebugIde();
        // 就绪信息
        const ready = await waitReady(child, args.timeoutMs);
        port = ready.cdpPort ?? null;
        if (!port) {
          skipReasons.push('调试实例未提供 CDP 端口');
        }
      }
      if (port) {
        cdp = await connectCdp(port);
        phase = 'run';
        if (!(await waitForSelector(cdp, '.ref-settings-btn', 60000))) {
          throw new Error('IDE 外壳未在 60s 内就绪');
        }
        originalMode = await readStoredColorMode(cdp);
        originalWorkspace = await readWorkspaceRoot(cdp);
        for (const theme of resolveThemePasses(args.theme)) {
          // 主题切换结果
          const switched = await ensureTheme(cdp, theme);
          if (!switched.ok) {
            skipReasons.push(`主题 ${theme} 跳过：${switched.reason ?? '未知原因'}`);
            continue;
          }
          for (const spec of allSpecs) {
            try {
              await preparePanel(cdp, spec, prepareContext ?? undefined);
              // 面板快照
              const snapshot = await capturePanel(cdp, spec, theme);
              // 扩展面附加校验
              const extras = await collectPanelExtras(cdp, spec, theme);
              if (extras.skipReason) {
                // 可选面在默认启动态不可用：记 skipped，不计入整体状态
                skipped.push({ id: spec.id, theme, reason: extras.skipReason });
                await cleanupPanel(cdp, spec).catch(() => undefined);
                continue;
              }
              // 面板判定
              const verdict = evaluatePanelSnapshot(snapshot);
              if (extras.reasons.length > 0) {
                verdict.reasons.push(...extras.reasons);
                verdict.status = 'fail';
              }
              verdicts.push(verdict);
              if (extras.refreshSkipReason) {
                // 设置事件子项不可用单独记 skipped，面板本身仍计入覆盖
                skipped.push({
                  id: `${spec.id}:settingsEvent`,
                  theme,
                  reason: extras.refreshSkipReason,
                });
              }
              for (const check of spec.checks ?? []) {
                if (check === 'settingsEventRefresh' && extras.refreshSkipReason) {
                  continue;
                }
                coveredChecks.add(check);
              }
              captures.push({
                id: spec.id,
                theme,
                snapshot,
                screenshot: await saveScreenshot(cdp, spec, theme),
                extras,
              });
              await cleanupPanel(cdp, spec).catch(() => undefined);
            } catch (error) {
              if (isTransportError(error)) {
                throw error;
              }
              if (spec.optional) {
                // 可选面未出现（需实机触发）：记 skipped，不阻塞整体判定
                skipped.push({ id: spec.id, theme, reason: toMessage(error) });
                await cleanupPanel(cdp, spec).catch(() => undefined);
                continue;
              }
              verdicts.push({
                id: spec.id,
                theme,
                status: 'fail',
                reasons: [toMessage(error)],
              });
            }
          }
        }
        await restoreWorkspaceRoot(cdp, originalWorkspace).catch(() => undefined);
        await restoreColorMode(cdp, originalMode).catch(() => undefined);
      }
    }
  } catch (error) {
    if (phase === 'launch' || isTransportError(error)) {
      skipReasons.push(`Electron/CDP 不可用：${toMessage(error)}`);
    } else {
      verdicts.push({
        id: 'ui-smoke',
        theme: 'light',
        status: 'fail',
        reasons: [toMessage(error)],
      });
    }
  } finally {
    cdp?.close();
    if (child?.pid) {
      killTree(child.pid);
      await sleep(1000);
    }
  }
  // 汇总结果
  const summary = summarizeVerdicts(verdicts, skipReasons);
  // 报告
  const report: SmokeReport = {
    generatedAt: new Date().toISOString(),
    args,
    status: summary.status,
    summary,
    verdicts,
    captures,
    skipped,
    coveredChecks: [...coveredChecks],
    skipReasons,
    executableSteps: EXECUTABLE_STEPS,
  };
  // 报告路径
  const reportPath = writeReport(report);
  console.log(JSON.stringify({
    status: summary.status,
    summary,
    skipped,
    coveredChecks: [...coveredChecks],
    reportPath,
  }, null, 2));
  process.exitCode = summary.status === 'fail' ? 1 : 0;
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ status: 'fail', error: toMessage(error) }));
  process.exitCode = 1;
});
