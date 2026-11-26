#!/usr/bin/env node
/**
 * IDE 内核压力测试总控：就绪探测（缺失自动拉起）→ 种子 → 静态配对校验 → 逐 Wave 派发 → 汇总报告
 *
 * 用法：
 *   node scripts/cdp-stress/run.mjs                  # 全量
 *   node scripts/cdp-stress/run.mjs --waves W05,W08  # 指定批次
 *   node scripts/cdp-stress/run.mjs --check          # 仅静态校验（不连实例）
 *   node scripts/cdp-stress/run.mjs --profile kernel --fast --only-failed
 *     # kernel=只跑 IDE 内核/RPC 用例（跳过页面操作型）；fast=缩短等待轮询；
 *     # only-failed=仅重跑上次未通过/定义或 commit/模型变更的用例
 *   node scripts/cdp-stress/run.mjs --changed --jobs 2
 *     # changed=只跑缓存失效用例；jobs=机械型 parallelSafe 用例并行批大小
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import { waitReady, READY_FILE } from '../cdp-e2e/lib.mjs';
import { createRpc } from './lib/rpc.mjs';
import { connectCdp } from './lib/cdp.mjs';
import { seedWorkspace, cleanupSeed } from './lib/seed.mjs';
import { createJudge } from './lib/judge.mjs';
import { runCase } from './lib/harness.mjs';
import { assertCoverage } from './lib/defs.mjs';
import { checkWaveToolReferences } from './lib/toolContract.mjs';
import { writeReport, registerBug, summarize } from './lib/report.mjs';
import { readReady, launchIdeInstanceAutoPort } from './lib/restart.mjs';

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
  const onlyFailed = args.includes('--only-failed');
  const changed = args.includes('--changed');
  const fast = args.includes('--fast');
  const profileIdx = args.indexOf('--profile');
  const profile = profileIdx >= 0 && args[profileIdx + 1] ? args[profileIdx + 1].trim() : 'full';
  const jobsIdx = args.indexOf('--jobs');
  const jobs = jobsIdx >= 0 && args[jobsIdx + 1] ? Math.max(1, Number(args[jobsIdx + 1]) || 1) : 1;
  return { waves, cases, skip, checkOnly, onlyFailed, changed, fast, profile, jobs };
}

/** 增量状态文件（按 commit + 模型 + 用例定义 hash 失效） */
const STATE_FILE = path.resolve('node_modules/.cache/yuna-stress/state.json');

/** 页面操作型用例：kernel 画像直接跳过（只测 IDE 内核/RPC 链路） */
const UI_CASE_IDS = new Set([
  'W13-C02',
  'W14-C04',
  'W14-C05',
  'W16-C05',
  'W18-C01',
  'W18-C02',
  'W18-C03',
  'W18-C04',
  'W18-C05',
  'W18-C06',
  'W18-C07',
  'W18-C08',
  'W19-C05',
  'W22-C07',
  'W22-C08',
]);

/** 夜间重型用例：gate 画像跳过（长循环/多次重启） */
const NIGHTLY_CASE_IDS = new Set([
  'W22-C01',
  'W22-C02',
  'W22-C03',
  'W22-C04',
  'W22-C07',
]);

/** 机械型用例：硬断言已覆盖验收标准，跳过 LLM 评审 */
const MECHANICAL_CASE_IDS = new Set([
  'W01-C15',
  'W13-C02',
  'W13-C03',
  'W13-C06',
  'W14-C03',
  'W15-C03',
  'W19-C01',
  'W19-C02',
  'W19-C04',
  'W19-C06',
  'W19-C08',
  'W20-C01',
  'W20-C02',
  'W20-C03',
  'W20-C04',
  'W20-C05',
  'W20-C06',
  'W20-C07',
  'W20-C10',
  'W20-C11',
  'W20-C12',
  'W21-C02',
  'W21-C03',
  'W21-C05',
  'W21-C06',
  'W21-C07',
  'W22-C01',
  'W22-C02',
  'W22-C03',
  'W22-C04',
  'W22-C06',
  'W22-C08',
  'W22-C10',
  'W23-C01',
  'W23-C02',
  'W23-C03',
  'W24-C01',
  'W24-C02',
  'W24-C03',
  'W24-C04',
]);

/** 可并行执行的纯 RPC 用例（不修改全局设置/窗口焦点） */
const PARALLEL_SAFE_CASE_IDS = new Set([
  'W20-C09',
  'W20-C12',
  'W23-C02',
  'W23-C03',
]);

/** 给用例补充画像标记（集中在总控维护，避免散落各 wave） */
function annotateCaseProfiles(allWaves) {
  for (const wave of allWaves) {
    for (const caseDef of wave.cases) {
      if (UI_CASE_IDS.has(caseDef.id)) {
        caseDef.ui = true;
      }
      if (NIGHTLY_CASE_IDS.has(caseDef.id)) {
        caseDef.nightlyOnly = true;
      }
      if (MECHANICAL_CASE_IDS.has(caseDef.id)) {
        caseDef.mechanical = true;
      }
      if (PARALLEL_SAFE_CASE_IDS.has(caseDef.id)) {
        caseDef.parallelSafe = true;
      }
    }
  }
}

/** 读取增量状态（损坏时按空处理） */
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** 原子写增量状态 */
function saveState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, STATE_FILE);
  } catch {
    // info 状态文件写失败不影响压测主流程
  }
}

/** 用例定义稳定 hash（函数取源码，避免仅改超时/断言时不失效） */
function caseDefHash(caseDef) {
  const raw = JSON.stringify(caseDef, (_key, value) =>
    typeof value === 'function' ? String(value) : value,
  );
  return crypto.createHash('sha1').update(raw).digest('hex');
}

/** 用例 id 排序键（按 Wave + 用例号 + 孪生后缀稳定排序，避免文件拆分顺序改变执行顺序） */
function compareCaseId(a, b) {
  // 标准 id：W01-C05 / W01-C05F
  const matchA = /^([A-Z]+)(\d+)-C(\d+)([A-Z]*)$/.exec(String(a ?? ''));
  const matchB = /^([A-Z]+)(\d+)-C(\d+)([A-Z]*)$/.exec(String(b ?? ''));
  if (!matchA || !matchB) {
    return String(a ?? '').localeCompare(String(b ?? ''));
  }
  if (matchA[1] !== matchB[1]) {
    return matchA[1].localeCompare(matchB[1]);
  }
  if (Number(matchA[2]) !== Number(matchB[2])) {
    return Number(matchA[2]) - Number(matchB[2]);
  }
  if (Number(matchA[3]) !== Number(matchB[3])) {
    return Number(matchA[3]) - Number(matchB[3]);
  }
  return matchA[4].localeCompare(matchB[4]);
}

/** 加载 waves 目录下全部 wave 模块 */
async function loadWaves() {
  const dir = path.join(__dirname, 'waves');
  const files = fs.readdirSync(dir).filter((f) => /^w\d{2}-.*\.mjs$/.test(f)).sort();
  /** 按 Wave id 聚合：同一 Wave 拆多个文件时合并后再统一按用例号排序 */
  const wavesById = new Map();
  for (const f of files) {
    const mod = await import(pathToFileURL(path.join(dir, f)).href);
    const wave = mod.default;
    if (!wave || !wave.wave || !Array.isArray(wave.cases)) {
      throw new Error(`wave 模块格式非法: ${f}（需 default { wave, cases }）`);
    }
    // info 同一 Wave 的多个模块合并到同一波次，避免 C05-C08 抢在 C01-C04 前执行污染现场
    const existing = wavesById.get(wave.wave);
    if (existing) {
      existing.cases.push(...wave.cases);
    } else {
      wavesById.set(wave.wave, { ...wave, cases: [...wave.cases] });
    }
  }
  // info 合并后统一按用例号排序，保证跨模块也按 C01…C08 执行
  const waves = [...wavesById.values()];
  for (const wave of waves) {
    wave.cases.sort((a, b) => compareCaseId(a.id, b.id));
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
  // info 拉新实例前删除陈旧 ready 文件，否则 waitReady 会立刻读到旧端口并误判就绪
  fs.rmSync(READY_FILE, { force: true });
  console.log('[stress] 拉起 IDE 调试实例（start:debug:ide 等价环境，自动选空闲端口）...');
  // info 自动选空闲端口，规避 Windows 幽灵端口；ready 后继续等 IDE 页面 target 出现
  const { child } = await launchIdeInstanceAutoPort();
  ready = await waitReady(child, 180_000);
  const pageDeadline = Date.now() + 120_000;
  while (Date.now() < pageDeadline) {
    try {
      const list = await (
        await fetch(`http://127.0.0.1:${ready.cdpPort}/json/list`, { signal: AbortSignal.timeout(3000) })
      ).json();
      if (Array.isArray(list) && list.some((t) => t.type === 'page' && t.url.includes('/packages/ide/ide.html'))) {
        break;
      }
    } catch {
      // info 页面 target 尚未就绪，继续轮询
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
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
  const {
    waves: waveFilter,
    cases: caseFilter,
    skip: skipFilter,
    checkOnly,
    onlyFailed,
    changed,
    fast,
    profile,
    jobs,
  } = parseArgs();
  // info 快速模式：缩短空闲 settle 与轮询间隔（chat.mjs 运行时读取）
  if (fast) {
    process.env.STRESS_FAST = '1';
  }
  if (!['full', 'gate', 'kernel'].includes(profile)) {
    console.warn(`[stress] 未知画像 ${profile}，按 full 处理`);
  }
  const runId = process.env.STRESS_RUN_ID || String(Date.now());
  const testModel = process.env.STRESS_TEST_MODEL || '';
  const judgeModel = process.env.STRESS_JUDGE_MODEL || '';

  // info 1. 加载全部 wave 并做静态校验（H-PAIR-COVERAGE：缺失即启动失败）
  const allWaves = await loadWaves();
  annotateCaseProfiles(allWaves);
  const coverage = assertCoverage(allWaves);
  if (!coverage.ok) {
    console.error('[stress] 静态配对/计数校验失败：');
    for (const e of coverage.errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }
  console.log(`[stress] 静态校验通过：${allWaves.length} 个 Wave，H-PAIR-COVERAGE OK`);
  // info 工具契约校验：wave prompt 显式引用的工具名必须存在于产品工具表（拦截 request_user_input 等旧名）
  const toolCheck = checkWaveToolReferences();
  if (!toolCheck.ok) {
    console.error('[stress] 工具契约校验失败：');
    for (const e of toolCheck.errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }
  console.log(
    `[stress] 工具契约校验通过：${toolCheck.toolCount} 个产品工具名，扫描 ${toolCheck.scanned} 个 wave`,
  );
  if (checkOnly) {
    return;
  }
  // info 用例过滤：先按 Wave 缩放，再在同批内只跑指定用例（缺陷复测用）
  const selectedWaves = waveFilter ? allWaves.filter((w) => waveFilter.includes(w.wave)) : allWaves;
  let waves = selectedWaves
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

  // info 画像预过滤：gate/kernel 可在拉起实例前直接跳过，避免只跑少数内核用例还等冷启动
  let profileSkipped = 0;
  waves = waves
    .map((wave) => ({
      ...wave,
      cases: wave.cases.filter((caseDef) => {
        if ((profile === 'gate' || profile === 'kernel') && caseDef.nightlyOnly === true) {
          profileSkipped += 1;
          return false;
        }
        if (profile === 'kernel' && caseDef.ui === true) {
          profileSkipped += 1;
          return false;
        }
        return true;
      }),
    }))
    .filter((wave) => wave.cases.length > 0);
  if (waves.length === 0) {
    console.log(`[stress] 画像=${profile} 过滤后无待执行用例（跳过 ${profileSkipped} 例），无需拉起实例`);
    return;
  }
  if (profileSkipped > 0) {
    console.log(`[stress] 画像=${profile} 预跳过 ${profileSkipped} 例`);
  }

  // info 2. 就绪探测 / 自动拉起
  const ready = await ensureReady();
  // info CDP 页面可能晚于 ready 文件出现：有界重试，避免刚拉起时 connect 失败
  let cdp = null;
  const cdpDeadline = Date.now() + 120_000;
  while (Date.now() < cdpDeadline) {
    try {
      cdp = await connectCdp(ready.cdpPort);
      break;
    } catch (err) {
      console.warn(`[stress] CDP 连接未就绪，重试中：${err?.message ?? err}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!cdp) {
    throw new Error('CDP 页面在 120s 内未就绪');
  }
  // info 非 kernel 画像需要真实页面：等应用引导完成（避免在启动失败页跑 UI 用例）
  if (profile !== 'kernel') {
    const bootDeadline = Date.now() + 120_000;
    let booted = false;
    while (Date.now() < bootDeadline) {
      try {
        booted = await cdp.evalJs(
          `Boolean(document.querySelector('.ref-agent-thread-row') || document.querySelector('.ref-composer-rich-input'))`,
        );
      } catch {
        booted = false;
      }
      if (booted) {
        break;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (!booted) {
      console.warn('[stress] 应用页面 120s 内未完成引导，UI 用例可能失败');
    }
  }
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

  // info 增量过滤：按 commit + 模型 + 用例定义 hash 跳过已通过/未变更用例
  const commit = currentCommit();
  const state = loadState();
  let stateSkipped = 0;
  waves = waves
    .map((wave) => ({
      ...wave,
      cases: wave.cases.filter((caseDef) => {
        const cached = state[caseDef.id];
        const valid =
          cached &&
          cached.commit === commit &&
          cached.model === effectiveTestModel &&
          cached.defHash === caseDefHash(caseDef);
        if (onlyFailed && valid && (cached.verdict === 'PASS' || cached.verdict === 'PASS-EQUIV')) {
          stateSkipped += 1;
          return false;
        }
        if (changed && valid) {
          stateSkipped += 1;
          return false;
        }
        return true;
      }),
    }))
    .filter((wave) => wave.cases.length > 0);
  console.log(
    `[stress] 画像=${profile} onlyFailed=${onlyFailed} changed=${changed} fast=${fast} jobs=${jobs}；增量跳过 ${stateSkipped} 例`,
  );
  if (waves.length === 0) {
    console.log('[stress] 无待执行用例（增量过滤后为空）');
    cdp.close();
    return;
  }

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
    /** 记录单用例结果并更新增量状态；返回是否触发停止 */
    const handleResult = (result, caseDef) => {
      results.push(result);
      // info 增量状态：按 commit + 模型 + 用例定义 hash 记录，供 --only-failed/--changed 复用
      state[result.id] = {
        commit,
        model: effectiveTestModel,
        defHash: caseDefHash(caseDef),
        verdict: result.verdict,
        durationMs: result.durationMs,
        at: Date.now(),
      };
      saveState(state);
      const mark = result.verdict === 'PASS' || result.verdict === 'PASS-EQUIV' ? '✓' : result.verdict === 'REVIEW' ? '?' : '✗';
      console.log(`[stress] ${mark} ${result.id} ${result.verdict} ${(result.durationMs / 1000).toFixed(1)}s ${result.reason ?? ''}`);
      // info 遇 FAIL 即停：登记 Bug 并中断（第十节处理流程）；批量巡检模式改为继续收集
      if (result.verdict === 'FAIL') {
        const bugFile = registerBug({ runId, result });
        console.error(`[stress] FAIL 登记：${bugFile}`);
        if (!continueOnFail) {
          console.error('[stress] FAIL 停止');
          stopped = true;
          return true;
        }
      }
      return false;
    };
    try {
      for (let index = 0; index < wave.cases.length; index += 1) {
        const caseDef = wave.cases[index];
        // info 并行批：仅机械型 + parallelSafe 用例，按 --jobs 上限聚批（无共享评审线程/全局设置）
        if (jobs > 1 && caseDef.parallelSafe === true && caseDef.mechanical === true) {
          const batch = [caseDef];
          let cursor = index + 1;
          while (cursor < wave.cases.length && batch.length < jobs) {
            const next = wave.cases[cursor];
            if (next.parallelSafe !== true || next.mechanical !== true) {
              break;
            }
            batch.push(next);
            cursor += 1;
          }
          if (batch.length > 1) {
            console.log(`[stress] 并行批（${batch.length}）：${batch.map((item) => item.id).join(', ')}`);
            const batchResults = await Promise.all(
              batch.map((item) => runCase({ wave, caseDef: item, env })),
            );
            let shouldStop = false;
            for (let bi = 0; bi < batch.length; bi += 1) {
              if (handleResult(batchResults[bi], batch[bi])) {
                shouldStop = true;
              }
            }
            index = cursor - 1;
            if (shouldStop) {
              break;
            }
            continue;
          }
        }
        const result = await runCase({ wave, caseDef, env });
        if (handleResult(result, caseDef)) {
          break;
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
  const envInfo = { testModel: effectiveTestModel, judgeModel, commit, profile };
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
