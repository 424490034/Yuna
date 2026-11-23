#!/usr/bin/env node

/**
 * 运行生产依赖审计并输出可归档的摘要。
 * 用法：node scripts/security-audit.mjs [--input audit.json] [--out-dir build/security]
 */

import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** 默认输出目录 */
const DEFAULT_OUT_DIR = path.join('build', 'security');

/** 官方审计端点 */
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org';

/**
 * 解析参数
 * @param {string[]} argv 参数
 * @returns {{ input: string, outDir: string, json: boolean }} 参数
 */
const parseArgs = (argv) => {
  const options = { input: '', outDir: DEFAULT_OUT_DIR, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--input') {
      options.input = argv[++index] ?? '';
      continue;
    }
    if (item === '--out-dir') {
      options.outDir = argv[++index] ?? DEFAULT_OUT_DIR;
      continue;
    }
    if (item === '--json') {
      options.json = true;
      continue;
    }
    throw new Error(`未知参数：${item}`);
  }
  return options;
};

/**
 * 读取审计结果
 * @param {string} input 输入文件，空串表示在线运行
 * @returns {{ raw: string, parsed: Record<string, unknown> }} 审计结果
 */
const loadAudit = async (input) => {
  if (input) {
    const raw = await readFile(input, 'utf8');
    return { raw, parsed: JSON.parse(raw) };
  }
  const result = spawnSync(
    'pnpm',
    ['audit', '--prod', '--registry', OFFICIAL_REGISTRY, '--json'],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: true,
    },
  );
  if (result.error) {
    throw result.error;
  }
  const raw = (result.stdout || '').trim();
  if (!raw) {
    throw new Error(result.stderr || 'pnpm audit 未返回结果');
  }
  return { raw, parsed: JSON.parse(raw) };
};

/**
 * 读取漏洞计数
 * @param {Record<string, unknown>} audit 审计结果
 * @returns {{ critical: number, high: number, moderate: number, low: number }} 计数
 */
const readCounts = (audit) => {
  const metadata = audit.metadata;
  const vulnerabilities =
    typeof metadata === 'object' && metadata !== null
      ? metadata.vulnerabilities
      : null;
  const read = (key) => {
    if (typeof vulnerabilities !== 'object' || vulnerabilities === null) {
      return 0;
    }
    const value = vulnerabilities[key];
    return typeof value === 'number' ? value : 0;
  };
  return {
    critical: read('critical'),
    high: read('high'),
    moderate: read('moderate'),
    low: read('low'),
  };
};

/**
 * 提取严重条目
 * @param {Record<string, unknown>} audit 审计结果
 * @returns {Array<Record<string, unknown>>} 严重条目
 */
const readSevere = (audit) => {
  const advisories = audit.advisories;
  if (typeof advisories !== 'object' || advisories === null) {
    return [];
  }
  const rows = [];
  for (const [id, value] of Object.entries(advisories)) {
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const severity = value.severity;
    if (severity !== 'critical' && severity !== 'high') {
      continue;
    }
    const findings = Array.isArray(value.findings) ? value.findings : [];
    const paths = findings.flatMap((finding) =>
      typeof finding === 'object' &&
      finding !== null &&
      Array.isArray(finding.paths)
        ? finding.paths.filter((item) => typeof item === 'string')
        : [],
    );
    rows.push({
      id,
      severity,
      module: typeof value.module_name === 'string' ? value.module_name : '',
      title: typeof value.title === 'string' ? value.title : '',
      patched:
        typeof value.patched_versions === 'string'
          ? value.patched_versions
          : '',
      paths,
    });
  }
  return rows.sort((left, right) => {
    if (left.severity !== right.severity) {
      return left.severity === 'critical' ? -1 : 1;
    }
    return String(left.module).localeCompare(String(right.module));
  });
};

/**
 * 生成 Markdown 摘要
 * @param {ReturnType<typeof readCounts>} counts 计数
 * @param {Array<Record<string, unknown>>} severe 严重条目
 * @returns {string} Markdown
 */
const buildSummary = (counts, severe) => {
  const lines = [
    '# 生产依赖安全审计',
    '',
    `生成时间：${new Date().toISOString()}`,
    '',
    `- critical: ${counts.critical}`,
    `- high: ${counts.high}`,
    `- moderate: ${counts.moderate}`,
    `- low: ${counts.low}`,
    '',
    '## Critical / High',
    '',
  ];
  if (severe.length === 0) {
    lines.push('无。');
  } else {
    lines.push('| 级别 | 模块 | 建议 | 路径 |');
    lines.push('| --- | --- | --- | --- |');
    severe.forEach((item) => {
      const paths = Array.isArray(item.paths) ? item.paths.join('<br>') : '';
      lines.push(
        `| ${item.severity} | ${item.module} | ${item.patched || '无可用修复'} | ${paths} |`,
      );
    });
  }
  lines.push('');
  return lines.join('\n');
};

/**
 * 主流程
 */
const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  const audit = await loadAudit(options.input);
  const counts = readCounts(audit.parsed);
  const severe = readSevere(audit.parsed);
  const outDir = path.resolve(options.outDir);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'audit.json'), audit.raw, 'utf8');
  await writeFile(
    path.join(outDir, 'audit-summary.md'),
    buildSummary(counts, severe),
    'utf8',
  );
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ counts, severe, outDir }, null, 2)}\n`,
    );
  } else {
    process.stdout.write(
      `critical=${counts.critical} high=${counts.high} moderate=${counts.moderate} low=${counts.low}\n`,
    );
    process.stdout.write(`输出：${outDir}\n`);
  }
  if (counts.critical > 0 || counts.high > 0) {
    process.exitCode = 1;
  }
};

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 2;
});
