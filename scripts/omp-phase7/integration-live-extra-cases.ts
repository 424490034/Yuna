/**
 * 七期补充联调：Tiny、专业工具、Research、浏览器模拟与默认门禁。
 */

import path from 'node:path';
import { dispatchPhase7RuntimeWithGate } from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/gatedDispatch';
import type { Phase7RuntimeDomain } from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';
import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../../src/shared/ide/capabilityPhase7Settings';
import { createResearchCommandRunner, runResearchExecution } from '../../src/main/utils/aiRuntime/ide/research/researchExecutionCore';
import { resolveResearchPolicy } from '../../src/main/utils/aiRuntime/ide/research/researchPolicyCore';
import { probeBrowserEngineCapabilities } from '../../src/main/utils/aiRuntime/ide/browser/browserEngineCapabilityCore';
import { selectBrowserEngine } from '../../src/main/utils/aiRuntime/ide/browser/browserEngineSelectionCore';
import { runTernToolAction } from '../../src/main/utils/aiRuntime/ide/browser/browserTernToolCore';
import type { TernSession } from '../../src/main/utils/aiRuntime/ide/browser/browserTernSessionCore';
import { createOvnfsServiceFacade } from '../../src/main/utils/aiRuntime/ide/ovnfs/ovnfsServiceFacadeCore';
import { FIXTURE_MODEL_CONTENT, FIXTURE_MODEL_SHA256 } from './integration-live-fixtures';
import {
  assert,
  dataOf,
  rpc,
  runCase,
  type IntegrationCaseResult,
  type IntegrationContext,
} from './integration-live-support';

/** 执行补充用例 */
export async function runExtraCases(
  context: IntegrationContext,
): Promise<IntegrationCaseResult[]> {
  const { workspace, repo, allowedRoots } = context;
  const cases: IntegrationCaseResult[] = [];

  cases.push(await runCase('tiny.download', async () => {
    const cacheRoot = path.join(workspace, 'tiny-cache');
    const catalog = {
      schemaVersion: 1,
      entries: [{
        key: 'fixture',
        version: '1.0.0',
        displayName: 'Fixture Model',
        totalBytes: FIXTURE_MODEL_CONTENT.length,
        files: [{
          name: 'model.json',
          bytes: FIXTURE_MODEL_CONTENT.length,
          sha256: FIXTURE_MODEL_SHA256,
        }],
        license: 'MIT',
        sourceId: 'local',
      }],
    };
    const sources = [{ id: 'local', baseUrl: context.fixtureBaseUrl }];
    dataOf(await rpc(context, 'tiny', 'download', {
      cacheRoot, catalog, sources, modelKey: 'fixture', version: '1.0.0',
    }));
    const list = dataOf(await rpc(context, 'tiny', 'list', { cacheRoot }));
    assert(JSON.stringify(list).includes('fixture'), 'tiny model not installed');
    dataOf(await rpc(context, 'tiny', 'delete', {
      cacheRoot, modelKey: 'fixture', version: '1.0.0',
    }));
    return '本地目录下载、安装、列出、删除 Tiny 模型';
  }));

  cases.push(await runCase('proTools.submit', async () => {
    const fakeTool = path.join(repo, 'markit.exe');
    const submitted = await rpc(context, 'proTools', 'submit', {
      enabled: true,
      tool: 'markit',
      cwd: repo,
      allowedRoots,
      tools: { markit: { enabled: true, executablePath: fakeTool } },
      args: ['slow.js'],
      readOnly: true,
      timeoutMs: 10_000,
    });
    const job = dataOf(submitted).job as Record<string, unknown>;
    const jobId = String(job.id);
    assert(jobId.length > 0, 'pro tool job id missing');
    const cancelled = await rpc(context, 'proTools', 'cancel', { jobId });
    assert(JSON.stringify(dataOf(cancelled)).includes('cancel'), 'pro tool job not cancelled');
    return '专业工具任务提交与取消';
  }));

  cases.push(await runCase('research.run', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 5,
      maxDurationMs: 60_000,
    });
    const result = await runResearchExecution({
      policy,
      cwd: repo,
      commands: [{ command: 'node', args: ['-e', 'console.log("research-ok")'], label: 'fixture' }],
      runner: createResearchCommandRunner(),
      storage: { projectDir: repo },
    });
    assert(result.ok, `research stop reason: ${result.stopReason}`);
    assert(String(result.outcomes[0]?.stdout).includes('research-ok'), 'research output missing');
    return 'Research 真实命令、状态与存储';
  }));

  cases.push(await runCase('browser.engine.sim', async () => {
    const capabilities = await probeBrowserEngineCapabilities({
      probes: {
        chromium: () => ({ available: true, version: 'sim-chromium' }),
        webkit: () => ({ available: false, reason: 'sim-missing' }),
      },
    });
    const selection = selectBrowserEngine({
      requested: 'webkit',
      capabilities,
      allowFallback: true,
    });
    assert(selection.selected === 'chromium', 'browser fallback did not select chromium');
    const fakeSession = {
      snapshot: { targets: [], state: 'connected', reconnects: 0 },
      status: async () => ({ connected: true, targetCount: 0 }),
      close: () => undefined,
    } as unknown as TernSession;
    const tern = await runTernToolAction(fakeSession, { action: 'status' });
    assert(tern.ok && tern.action === 'status', 'tern status action failed');
    return '浏览器引擎回退与 Tern 工具分发模拟通过';
  }));

  cases.push(await runCase('ovnfs.native.sim', async () => {
    const facade = createOvnfsServiceFacade({ maxTasks: 4, maxOvnfsTasks: 4 });
    const prepared = await facade.prepare({
      taskId: 'native-task',
      mainRoot: repo,
      policy: { enabled: true, allowedRoots, accessMode: 'write' },
      ovnfsAvailable: true,
    });
    assert(prepared.ok, 'native ovnfs prepare failed');
    assert(prepared.backend === 'ovnfs', 'native backend not selected');
    const read = await facade.read({ taskId: 'native-task', relativePath: 'hello.txt' });
    assert(read.ok && read.text.includes('hello phase7'), 'native read mismatch');
    const written = await facade.write({ taskId: 'native-task', relativePath: 'native.txt', content: 'native-ok' });
    assert(written.ok, 'native write failed');
    const released = await facade.release({ taskId: 'native-task', success: true });
    assert(released.ok, 'native release failed');
    return 'OVNFS 原生后端选择、读写与释放模拟通过';
  }));

  cases.push(await runCase('feature.gates', async () => {
    const denyCases: Array<[Phase7RuntimeDomain, string]> = [
      ['eval', 'run'],
      ['spotlight', 'query'],
      ['predict', 'start'],
      ['ovnfs', 'prepare'],
      ['tiny', 'download'],
    ];
    for (const [domain, action] of denyCases) {
      const response = await dispatchPhase7RuntimeWithGate(
        { domain, action, payload: {} },
        { settings: DEFAULT_PHASE7_CAPABILITY_SETTINGS },
      );
      assert(
        response.ok === false && response.code === 'disabled',
        `${domain}.${action} not gated`,
      );
    }
    return '默认关闭时五个写入口均被门禁拒绝';
  }));

  return cases;
}
