/**
 * 报告生成：逐用例结果 → report-<runId>.md + report-<runId>.json（第十一节格式）
 */
import fs from 'node:fs';
import path from 'node:path';
import { STRESS_ROOT } from './seed.mjs';

/** 汇总统计 */
export function summarize(results) {
  const stat = { total: results.length, PASS: 0, 'PASS-EQUIV': 0, FAIL: 0, REVIEW: 0 };
  let durationTotal = 0;
  for (const r of results) {
    stat[r.verdict] = (stat[r.verdict] ?? 0) + 1;
    durationTotal += r.durationMs ?? 0;
  }
  stat.avgDurationSec = results.length > 0 ? Number((durationTotal / results.length / 1000).toFixed(1)) : 0;
  // info 路由统计（仅 F 孪生）
  const twins = results.filter((r) => r.isTwin);
  const routeHit = twins.filter((r) => r.verdict === 'PASS' || r.verdict === 'PASS-EQUIV').length;
  const routeEquiv = twins.filter((r) => r.verdict === 'PASS-EQUIV').length;
  const routeFail = twins.filter((r) => r.verdict === 'FAIL').length;
  stat.twins = { total: twins.length, routeHit, routeEquiv, routeFail };
  return stat;
}

/** 逐 Wave 汇总行 */
function waveTable(results) {
  const byWave = new Map();
  for (const r of results) {
    if (!byWave.has(r.wave)) {
      byWave.set(r.wave, { wave: r.wave, PASS: 0, 'PASS-EQUIV': 0, FAIL: 0, REVIEW: 0, fails: [] });
    }
    const row = byWave.get(r.wave);
    row[r.verdict] = (row[r.verdict] ?? 0) + 1;
    if (r.verdict === 'FAIL') {
      row.fails.push(r.id);
    }
  }
  return [...byWave.values()];
}

/** 生成 Markdown 报告 */
export function renderMarkdown({ runId, env, results }) {
  const stat = summarize(results);
  const lines = [];
  lines.push(`# 压力测试报告 ${runId}`);
  lines.push('');
  lines.push(`- 环境：模型 ${env.testModel || '默认'} / 评审 ${env.judgeModel || '默认'} / commit ${env.commit || '未知'}`);
  lines.push(`- 总计：${stat.total} | PASS ${stat.PASS ?? 0} | PASS-EQUIV ${stat['PASS-EQUIV'] ?? 0} | FAIL ${stat.FAIL ?? 0} | REVIEW ${stat.REVIEW ?? 0} | 平均耗时 ${stat.avgDurationSec}s`);
  lines.push('');
  lines.push('## 路由对照（孪生配对）');
  lines.push('');
  lines.push(`- F 孪生：${stat.twins.total} 个 | 路由命中（R-ROUTE-1/2）${stat.twins.routeHit} | 等价路径（PASS-EQUIV）${stat.twins.routeEquiv} | 路由失败 ${stat.twins.routeFail}`);
  lines.push(`- 天然对照：7 处（W04-C08/C09/C10、W12-C02/C04、W13-C07、W21-C08）`);
  const routeRate = stat.twins.total > 0 ? Math.round((stat.twins.routeHit / stat.twins.total) * 100) : 0;
  const equivRate = stat.twins.routeHit > 0 ? Math.round((stat.twins.routeEquiv / stat.twins.routeHit) * 100) : 0;
  lines.push(`- 路由合理率：${routeRate}%（门禁 ≥80%）`);
  lines.push(`- 等价路径占比：${equivRate}%（>40% 需归因）`);
  lines.push('');
  const twinRows = results.filter((r) => r.isTwin);
  if (twinRows.length > 0) {
    lines.push('| 孪生 ID | chosePath | expectedPath | equivalent | verdict |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of twinRows) {
      lines.push(`| ${r.id} | ${r.routing?.chosePath ?? '-'} | ${r.routing?.expectedPath ?? '-'} | ${r.routing?.equivalent ?? '-'} | ${r.verdict} |`);
    }
    lines.push('');
  }
  lines.push('| Wave | PASS | PASS-EQUIV | FAIL | REVIEW | 失败用例 | 一句话归因 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of waveTable(results)) {
    lines.push(`| ${row.wave} | ${row.PASS} | ${row['PASS-EQUIV']} | ${row.FAIL} | ${row.REVIEW} | ${row.fails.join(',') || '-'} | ${row.fails.length > 0 ? '见 FAIL 明细' : '-'} |`);
  }
  lines.push('');
  const fails = results.filter((r) => r.verdict === 'FAIL' || r.verdict === 'REVIEW');
  if (fails.length > 0) {
    lines.push('## FAIL / REVIEW 明细');
    lines.push('');
    for (const r of fails) {
      lines.push(`### ${r.id}`);
      const failedHard = (r.hardResults ?? []).filter((h) => !h.pass);
      if (failedHard.length > 0) {
        lines.push(`- 硬断言：${failedHard.map((h) => `${h.id} 失败（${h.detail}）`).join('；')}`);
      }
      lines.push(`- 评审：verdict=${r.judgeVerdict ?? '无'}, summary=${r.reason ?? ''}`);
      if (r.error) {
        lines.push(`- 执行异常：${r.error.split('\n')[0]}`);
      }
      lines.push(`- Bug 登记：bugs/${runId}.md#${r.id}`);
      lines.push('');
    }
  }
  lines.push('## 全量用例明细');
  lines.push('');
  lines.push('| 用例 | Wave | 输入 | 判定 | 耗时(s) | 说明 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const r of results) {
    lines.push(`| ${r.id} | ${r.wave} | ${r.input} | ${r.verdict} | ${((r.durationMs ?? 0) / 1000).toFixed(1)} | ${(r.reason ?? '').slice(0, 80)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

/** 写报告（md + json），返回文件路径 */
export function writeReport({ runId, env, results }) {
  fs.mkdirSync(STRESS_ROOT, { recursive: true });
  const mdPath = path.join(STRESS_ROOT, `report-${runId}.md`);
  const jsonPath = path.join(STRESS_ROOT, `report-${runId}.json`);
  fs.writeFileSync(mdPath, renderMarkdown({ runId, env, results }));
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({ runId, env, stat: summarize(results), results }, null, 2),
  );
  return { mdPath, jsonPath };
}

/** 登记 Bug（第十节：追加到 bugs/<runId>.md） */
export function registerBug({ runId, result }) {
  const dir = path.join(STRESS_ROOT, 'bugs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${runId}.md`);
  const exists = fs.existsSync(file);
  const lines = [
    exists ? '' : `# Bug 登记 ${runId}`,
    '',
    `## ${result.id}`,
    `- 判定：${result.verdict}（${result.reason ?? ''}）`,
    `- 硬断言失败：${(result.hardResults ?? []).filter((h) => !h.pass).map((h) => `${h.id}(${h.detail})`).join('; ') || '无'}`,
    `- 评审：verdict=${result.judgeVerdict ?? '无'}`,
    `- 证据：${JSON.stringify(result.evidence ?? {}).slice(0, 500)}`,
    `- 执行异常：${(result.error ?? '').split('\n')[0] || '无'}`,
    `- 日志：output-debug-ide.txt`,
    '',
  ];
  fs.appendFileSync(file, lines.join('\n'));
  return file;
}
