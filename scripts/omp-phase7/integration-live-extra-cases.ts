/**
 * 七期补充联调：Tiny 本地目录下载、专业工具任务与默认门禁。
 */

import path from 'node:path';
import { dispatchPhase7RuntimeWithGate } from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/gatedDispatch';
import type { Phase7RuntimeDomain } from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';
import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../../src/shared/ide/capabilityPhase7Settings';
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
