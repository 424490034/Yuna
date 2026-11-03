#!/usr/bin/env node
/**
 * IDE 内核压力测试总控：就绪探测（缺失自动拉起）→ 种子 → 静态配对校验 → 逐 Wave 派发 → 汇总报告
 *
 * 用法：
 *   node scripts/cdp-stress/run.mjs                  # 全量
 *   node scripts/cdp-stress/run.mjs --waves W05,W08  # 指定批次
 *   node scripts/cdp-stress/run.mjs --check          # 仅静态校验（不连实例）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import { waitReady } from '../cdp-e2e/lib.mjs';
import { createRpc } from './lib/rpc.mjs';
import { connectCdp } from './lib/cdp.mjs';
import { seedWorkspace, cleanupSeed } from './lib/seed.mjs';
import { createJudge } from './lib/judge.mjs';
import { runCase } from './lib/harness.mjs';
import { assertCoverage } from './lib/defs.mjs';
import { writeReport, registerBug, summarize } from './lib/report.mjs';
import { readReady, launchIdeInstance } from './lib/restart.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 解析命令行参数 */
function parseArgs() {
  const args = process.argv.slice(2);
  const wavesIdx = args.indexOf('--waves');
  const waves = wavesIdx >= 0 && args[wavesIdx + 1] ? args[wavesIdx + 1].split(',').map((s) => s.trim()) : null;
  const casesIdx = args.indexOf('--cases');
  const cases = casesIdx >= 0 && args[casesIdx + 1] ? args[casesIdx + 1].split(',').map((s) => s.trim()) : null;
  const skipIdx = args.indexOf('--skip');
  const skip = skipIdx >= 0 && args[skipIdx + 1] ? args[skipIdx + 1].split(',').map((s) => s.trim()) : [];
  const checkOnly = args.includes('--check');
  return { waves, cases, skip, checkOnly };
}

/** 加载 waves 目录下全部 wave 模块 */
async function loadWaves() {
  const dir = path.join(__dirname, 'waves');
  const files = fs.readdirSync(dir).filter((f) => /^w\d{2}-.*\.mjs$/.test(f)).sort();
  const waves = [];
  for (const f of files) {
    const mod = await import(pathToFileURL(path.join(dir, f)).href);
    const wave = mod.default;
    if (!wave || !wave.wave || !Array.isArray(wave.cases)) {
      throw new Error(`wave 模块格式非法: ${f}（需 default { wave, cases }）`);
    }
    waves.push(wave);
  }
  return waves;
}

/** 就绪探测：已有 ready 且端口存活则复用，否则自动拉起 start:debug:ide 等价实例 */
async function ensureReady() {
  let ready = readReady();
  if (ready?.cdpPort) {
    const alive = await fetch(`http://127.0.0.1:${ready.cdpPort}/json/list`, { signal: AbortSignal.timeout(3000) })
      .then(() => true)
      .catch(() => false);
    if (alive) {
      console.log(`[stress] 复用现有实例 cdpPort=${ready.cdpPort} servePort=${ready.servePort}`);
      return ready;
    }
    console.log('[stress] ready 文件存在但端口无监听，重新拉起实例');
  }
  console.log('[stress] 拉起 IDE 调试实例（start:debug:ide 等价环境）...');
  const child = launchIdeInstance();
  ready = await waitReady(child, 180_000);
  console.log(`[stress] 实例就绪 cdpPort=${ready.cdpPort} servePort=${ready.servePort} pid=${ready.pid}`);
  return ready;
}

/** 取当前 commit 短 sha（报告展示） */
function currentCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/** 主流程 */
async function main() {
  const { waves: waveFilter, cases: caseFilter, skip: skipFilter, checkOnly } = parseArgs();
  const runId = process.env.STRESS_RUN_ID || String(Date.now());
  const testModel = process.env.STRESS_TEST_MODEL || '';
  const judgeModel = process.env.STRESS_JUDGE_MODEL || '';

  // info 1. 加载全部 wave 并做静态校验（H-PAIR-COVERAGE：缺失即启动失败）
  const allWaves = await loadWaves();
  const coverage = assertCoverage(allWaves);
  if (!coverage.ok) {
    console.error('[stress] 静态配对/计数校验失败：');
    for (const e of coverage.errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }
  console.log(`[stress] 静态校验通过：${allWaves.length} 个 Wave，H-PAIR-COVERAGE OK`);
  if (checkOnly) {
    return;
  }
  // info 用例过滤：先按 Wave 缩放，再在同批内只跑指定用例（缺陷复测用）
  const selectedWaves = waveFilter ? allWaves.filter((w) => waveFilter.includes(w.wave)) : allWaves;
  const waves = selectedWaves
    .map((w) => ({
      ...w,
      cases: w.cases.filter(
        (c) => (!caseFilter || caseFilter.includes(c.id)) && !skipFilter.includes(c.id),
      ),
    }))
    .filter((w) => w.cases.length > 0);
  // info 同一 Wave 可拆多个模块文件，缺失校验按 Wave id 去重比对
  if (waveFilter) {
    const missing = waveFilter.filter((w) => !allWaves.some((x) => x.wave === w));
    if (missing.length > 0) {
      console.error(`[stress] 指定 Wave 不存在: ${missing.join(',')}`);
      process.exit(1);
    }
  }

  // info 2. 就绪探测 / 自动拉起
  const ready = await ensureReady();
  const cdp = await connectCdp(ready.cdpPort);
  // info RPC 窗口身份必须与渲染窗口真实 yunaWinId 一致（窗口根/焦点/技能按窗口隔离），取不到才回退合成 id
  let winId = `stress-${runId}`;
  try {
    // info target URL 上的查询参数即窗口身份，优先于页面内读取（更早可用）
    const fromUrl = new URL(cdp.pageUrl).searchParams.get('yunaWinId');
    const search = await cdp.evalJs('location.search');
    const realWinId = fromUrl ?? new URLSearchParams(String(search ?? '')).get('yunaWinId');
    if (realWinId) {
      winId = realWinId;
    }
  } catch {
    // info 页面未就绪时保持合成 id（纯 RPC 用例仍可运行，UI 类用例可能因窗口不符而失败）
    console.warn('[stress] 未取到渲染窗口 yunaWinId，回退合成窗口身份，UI 类用例结果需谨慎解读');
  }
  const rpc = createRpc({ servePort: ready.servePort, winId });
  console.log(`[stress] RPC 窗口身份 yunaWinId=${winId}`);

  // info 解析生效测试模型：环境变量优先，其次全局默认，最后取首个启用模型（线程级模型覆盖校验需要具体 id）
  let effectiveTestModel = testModel;
  if (!effectiveTestModel) {
    try {
      const st = await rpc.settings('get', {});
      const settings = st?.settings ?? {};
      const enabled = Array.isArray(settings.models?.enabledIds) ? settings.models.enabledIds : [];
      effectiveTestModel = settings.defaultModel || enabled[0] || '';
    } catch (e) {
      console.warn('[stress] 读取设置解析默认模型失败，按未指定处理:', e?.message ?? e);
    }
  }
  console.log(`[stress] 测试模型 testModel=${effectiveTestModel || '(未指定)'} judgeModel=${judgeModel || '(默认)'}`);

  // info 3. 种子工作区 + 注册压测窗口工作区根（noThread 用例的 workspace/git RPC 依赖）
  const seed = seedWorkspace(runId);
  const openResp = await rpc.workspace('workspace:openPath', [seed.root]);
  if (openResp.ok !== true) {
    throw new Error(`种子工作区挂载失败: ${JSON.stringify(openResp)}`);
  }
  console.log(`[stress] 种子工作区: ${seed.root}（已挂载到窗口 ${rpc.winId}）`);

  // info 4. 逐 Wave 派发（Wave 串行、用例串行）
  const results = [];
  let stopped = false;
  // info 批量巡检：失败登记后继续跑完本批，用于一次性收集缺陷清单
  const continueOnFail = process.env.STRESS_CONTINUE_ON_FAIL === '1';
  for (const wave of waves) {
    if (stopped) {
      break;
    }
    console.log(`\n[stress] ==== ${wave.wave} ${wave.title ?? ''}（${wave.cases.length} 用例） ====`);
    const judge = await createJudge(rpc, wave.wave);
    if (judgeModel) {
      await rpc.chat('threads:setModelId', [judge.threadId, judgeModel]);
    }
    const env = { rpc, cdp, seed, runId, judge, testModel: effectiveTestModel, ready };
    // info 波次级设置快照：用例会改写设置域（如压缩阈值覆盖），超时/失败时 finally 强制还原，
    // info 防止一次性用例的配置泄漏污染后续所有波次（曾致阈值 2048 残留锁死后续轮次）
    const agentSettingsBefore =
      (await rpc.settings('get', {}).catch(() => null))?.settings?.agent ?? null;
    try {
      for (const caseDef of wave.cases) {
        const result = await runCase({ wave, caseDef, env });
        results.push(result);
        const mark = result.verdict === 'PASS' || result.verdict === 'PASS-EQUIV' ? '✓' : result.verdict === 'REVIEW' ? '?' : '✗';
        console.log(`[stress] ${mark} ${result.id} ${result.verdict} ${(result.durationMs / 1000).toFixed(1)}s ${result.reason ?? ''}`);
        // info 遇 FAIL 即停：登记 Bug 并中断（第十节处理流程）；批量巡检模式改为继续收集
        if (result.verdict === 'FAIL') {
          const bugFile = registerBug({ runId, result });
          console.error(`[stress] FAIL 登记：${bugFile}`);
          if (!continueOnFail) {
            console.error('[stress] FAIL 停止');
            stopped = true;
            break;
          }
        }
      }
    } finally {
      if (agentSettingsBefore) {
        await rpc
          .settings('set', { settings: { agent: agentSettingsBefore } })
          .catch(() => undefined);
      }
      await judge.destroy();
    }
  }

  // info 5. 汇总报告
  const envInfo = { testModel: effectiveTestModel, judgeModel, commit: currentCommit() };
  const { mdPath } = writeReport({ runId, env: envInfo, results });
  const stat = summarize(results);
  console.log(`\n[stress] 完成：${JSON.stringify(stat)}`);
  console.log(`[stress] 报告: ${mdPath}`);

  // info 6. 清理：失败保留种子供复查，全部通过则删除
  const hasFail = results.some((x) => x.verdict === 'FAIL');
  cleanupSeed(runId, { keep: hasFail });
  cdp.close();
  process.exit(hasFail ? 1 : 0);
}

main().catch((e) => {
  console.error('[stress] 致命错误:', e);
  process.exit(2);
});
