// info P1-7 首个端到端用例：写入配置 → 启动真实终端 → OS 进程表确认 CLI 进程存在
// info 断言不依赖应用自报：磁盘配置内容 + 连接对账 + 操作系统进程表三重校验

import * as os from 'os';
import * as path from 'path';

import {
  clearConfig,
  getAvailableTerminals,
  getConnection,
  installTool,
  launchTool,
  readConfigFiles,
  saveToolState,
  seedCliProvider,
  writeConfigFiles,
  type TerminalInfo,
} from '../harness/cliApi';
import {
  removeStaleLaunchScripts,
  restoreFile,
  snapshotFile,
  type FileSnapshot,
} from '../harness/fileBackup';
import {
  findNewProcessesByNeedles,
  killAllMatchingProcesses,
  killProcessTree,
  snapshotPids,
  waitForNewProcesses,
  type ProcessInfo,
} from '../harness/processes';

// info 用例定义（一个 CLI 一条端到端链路）
export interface CliE2eCase {
  id: string;
  name: string;
  toolId: string;
  executable: string;
  // info 磁盘配置文件绝对路径（用例前后快照还原，避免污染用户配置）
  configFilePath: string;
  // info 配置文件内的受管标识（写入后必须出现）
  managedMarker: string;
  // info 进程命令行命中词（用于在进程表中定位真实 CLI 进程）
  processNeedles: readonly string[];
  // info 需排除的包装进程命中词（终端外壳、临时 bat 等，不代表 CLI 本体已启动）
  processExcludeNeedles: readonly string[];
  providerProtocol:
    'anthropic-messages' | 'openai-completions' | 'openai-responses';
  model: string;
}

// info 断言收集器
class Checks {
  passed: string[] = [];
  failed: string[] = [];

  // info 记录断言结果
  add(ok: boolean, message: string): void {
    if (ok) this.passed.push(message);
    else this.failed.push(message);
  }
}

// info 用例执行结果
export interface CaseResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  passed: string[];
  failed: string[];
  evidence: string;
}

// info 用例执行环境
export interface CaseEnv {
  servePort: number;
  workDir: string;
  // info 供应商账户 id（每轮唯一，避免与用户自有账户混淆）
  providerId: string;
}

// info 选择启动终端：优先 Windows Terminal / PowerShell / CMD，否则取首个可用项
function pickTerminal(terminals: TerminalInfo[]): TerminalInfo | null {
  const preferred = ['WindowsTerminal', 'PowerShell', 'CMD', 'Terminal'];
  for (const id of preferred) {
    const hit = terminals.find((item) => item.id === id);
    if (hit) return hit;
  }
  return terminals[0] ?? null;
}

/** 执行单个 CLI 的端到端用例（配置写入 → 启动 → 进程断言 → 清理） */
export async function runCliLaunchCase(
  e2eCase: CliE2eCase,
  env: CaseEnv,
): Promise<CaseResult> {
  const startedAt = Date.now();
  const checks = new Checks();
  let snapshot: FileSnapshot | null = null;
  let launched: ProcessInfo[] = [];
  let wrapperProcesses: ProcessInfo[] = [];
  // info 启动前的进程基线（收尾复扫时排除既有进程）
  let baselinePids: Set<number> = new Set();
  const evidenceLines: string[] = [];

  // info 汇总结果（try / catch 共用同一出口）
  const finish = (): CaseResult => ({
    id: e2eCase.id,
    name: e2eCase.name,
    status: checks.failed.length === 0 ? 'PASS' : 'FAIL',
    durationMs: Date.now() - startedAt,
    passed: checks.passed,
    failed: checks.failed,
    evidence: evidenceLines.join('\n'),
  });

  try {
    // info 1. 快照用户配置，用例结束后还原
    snapshot = snapshotFile(e2eCase.configFilePath);

    // info 2. 播种供应商账户并写入面板选择（后续对账依赖 provider 解析）
    await seedCliProvider(env.servePort, {
      id: env.providerId,
      baseUrl: 'http://127.0.0.1:9/v1',
      model: e2eCase.model,
      apiProtocol: e2eCase.providerProtocol,
      apiKey: 'sk-e2e-cli',
    });
    const terminals = await getAvailableTerminals(env.servePort);
    const terminal = pickTerminal(terminals);
    checks.add(
      terminal !== null,
      `可用终端探测（${terminals.map((t) => t.id).join(',') || '空'}）`,
    );
    if (!terminal) return finish();

    const saved = await saveToolState(env.servePort, e2eCase.toolId, {
      current: env.providerId,
      providers: { [env.providerId]: { modelId: e2eCase.model } },
      terminal: terminal.id,
      directory: env.workDir,
    });
    checks.add(
      saved,
      '面板状态保存（current / providers / terminal / directory）',
    );

    // info 3. 安装：未装时由安装接口自动安装（耗时放宽），已装为幂等
    const install = await installTool(env.servePort, e2eCase.toolId);
    evidenceLines.push(`install: ${JSON.stringify(install)}`);
    checks.add(
      install.ok,
      `安装/确认可执行文件${install.version ? `（v${install.version}）` : ''}`,
    );
    if (!install.ok) return finish();

    // info 4. 写入配置并校验磁盘内容
    const written = await writeConfigFiles(env.servePort, {
      toolId: e2eCase.toolId,
      providerId: env.providerId,
      model: e2eCase.model,
    });
    checks.add(
      written.success,
      `配置写入${written.message ? `（${written.message}）` : ''}`,
    );
    if (!written.success) return finish();

    const files = await readConfigFiles(env.servePort, e2eCase.toolId);
    const configText = files.map((file) => file.content ?? '').join('\n');
    checks.add(
      configText.includes(e2eCase.managedMarker),
      `磁盘配置包含受管标识 ${e2eCase.managedMarker}`,
    );

    // info 5. 连接对账：面板所选连接与磁盘配置一致
    const audit = await getConnection(env.servePort, e2eCase.toolId);
    evidenceLines.push(`audit: ${JSON.stringify(audit)}`);
    checks.add(audit.matches === true, '连接对账 matches=true');

    // info 6. 真实拉起终端，随后在 OS 进程表中确认进程存在
    baselinePids = await snapshotPids();
    const launchedResult = await launchTool(env.servePort, {
      toolId: e2eCase.toolId,
      executable: e2eCase.executable,
      directory: env.workDir,
      terminal: terminal.id,
      providerId: env.providerId,
      modelId: e2eCase.model,
    });
    evidenceLines.push(`launch: ${JSON.stringify(launchedResult)}`);
    checks.add(
      launchedResult.success,
      `启动终端${launchedResult.message ? `（${launchedResult.message}）` : ''}`,
    );

    if (launchedResult.success) {
      launched = await waitForNewProcesses(
        baselinePids,
        e2eCase.processNeedles,
        120_000,
        {
          excludeNeedles: e2eCase.processExcludeNeedles,
        },
      );
      evidenceLines.push(
        `processes: ${launched.map((item) => `${item.pid}:${item.commandLine.slice(0, 160)}`).join(' | ') || '无'}`,
      );
      checks.add(
        launched.length > 0,
        `OS 进程表出现 ${e2eCase.executable} 本体进程（命中 ${e2eCase.processNeedles.join('/')}）`,
      );
      // info 终端外壳进程不在断言范围，但收尾时一并结束，避免遗留窗口
      wrapperProcesses = await findNewProcessesByNeedles(
        baselinePids,
        e2eCase.processExcludeNeedles,
      ).catch(() => []);
    }

    return finish();
  } catch (error) {
    checks.add(
      false,
      `用例异常：${error instanceof Error ? error.message : String(error)}`,
    );
    return finish();
  } finally {
    // info 收尾：先杀终端外壳与 CLI 进程树，多轮复扫防派生进程残留，再清受管配置并还原用户配置
    for (const item of [...wrapperProcesses, ...launched]) {
      await killProcessTree(item.pid);
    }
    if (launched.length > 0 || wrapperProcesses.length > 0) {
      const leftovers = await killAllMatchingProcesses(baselinePids, [
        ...e2eCase.processNeedles,
        ...e2eCase.processExcludeNeedles,
      ]);
      if (leftovers.length > 0) {
        evidenceLines.push(
          `leftovers: ${leftovers.map((item) => `${item.pid}:${item.name}`).join(', ')}`,
        );
      }
    }
    try {
      await clearConfig(env.servePort, e2eCase.toolId);
    } catch {
      // info 清理接口失败不覆盖用例结论
    }
    if (snapshot) restoreFile(snapshot);
    // info 启动器写出的临时脚本由应用 60s 后自删；用例提前结束应用时自行清理
    removeStaleLaunchScripts(e2eCase.toolId, startedAt);
  }
}

// info 默认用例表（首个用例：Claude Code）
export function buildDefaultCases(): CliE2eCase[] {
  const home = os.homedir();
  return [
    {
      id: 'CLI-C01',
      name: 'Claude Code 配置写入 → 启动 → 进程存在',
      toolId: 'claude-code',
      executable: 'claude',
      configFilePath: path.join(home, '.claude', 'settings.json'),
      managedMarker: 'ANTHROPIC_AUTH_TOKEN',
      // info 命中真实安装路径：npm 全局装（@anthropic-ai/claude-code）与 mise 托管装（npm-anthropic-ai-claude-code）两种产物
      processNeedles: [
        '@anthropic-ai\\claude-code',
        'npm-anthropic-ai-claude-code',
      ],
      processExcludeNeedles: ['.bat', 'code-cli-claude-code'],
      providerProtocol: 'anthropic-messages',
      model: 'claude-sonnet-4-e2e',
    },
  ];
}
