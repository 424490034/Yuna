/**
 * 文档完整性校验脚本（支持变更识别）
 *
 * Pulse CI 集成：项目专属的文档校验工具，与 Pulse CLI 互补。
 * 读取 openspec/changes/ 目录结构进行校验，不依赖 .pulse.yaml。
 *
 * 校验目标：
 *   1. 每个 openspec/changes/{变更名}/ 至少存在基线文档 proposal.md、design.md
 *   2. 每个变更目录必须存在 tasks.md（必备文档，缺失即 error）
 *   3. 技术债文件命名规范（tech-debt.md）
 *
 * 目录结构（OpenSpec）：
 *   openspec/changes/{change-name}/
 *     proposal.md      基线文档
 *     design.md        基线文档
 *     tasks.md         必备文档
 *     tech-debt.md     可选
 *     specs/           可选设计文档子目录（interface.md / testing.md / ui-design.md）
 *
 * 用法：
 *   pnpm run docs:lint              # 阻断 error
 *   pnpm run docs:lint -- --report  # 仅输出报告，不阻断
 *
 * 退出码：0 通过，1 失败（--report 模式恒为 0）
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const DOCS_DIR = join(ROOT, 'openspec', 'changes');

/* 基线文档清单（缺一即视为该变更不完整，降级为 warn） */
const BASELINE_DOCS = ['proposal.md', 'design.md'];

/* 必备文档（缺失即 error） */
const REQUIRED_DOC = 'tasks.md';

/* 技术债标准命名 */
const TECH_DEBT_FILE = 'tech-debt.md';

/* proposal 追问 5 维度关键词（用于检测需求追问段是否存在） */
const BRAINSTORM_KEYWORDS = ['输入边界', '输出格式', '并发与竞态', '依赖与影响', '降级方案'];

/* 命令行参数解析 */
const REPORT_ONLY = process.argv.includes('--report');

/* 校验结果收集 */
const issues = [];

/* 健康度报告数据收集（仅 --report 模式输出） */
const healthMetrics = {
  changes: 0,
  changesWithTasks: 0,
  orphanChanges: [],
};

/**
 * 安全读取目录
 * @param {string} dir - 目录路径
 * @returns {Promise<string[]>} 子项名称数组
 */
async function safeReadDir(dir) {
  if (!existsSync(dir)) return [];
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

/**
 * 判断路径是否为目录
 * @param {string} p - 路径
 * @returns {Promise<boolean>}
 */
async function isDirectory(p) {
  const s = await stat(p).catch(() => null);
  return !!s && s.isDirectory();
}

/**
 * 校验单个变更目录的文档完整性
 * @param {string} changeDir - 变更目录绝对路径
 * @param {string} changeName - 变更名
 * @param {string[]} files - 目录子项
 */
async function checkChange(changeDir, changeName, files) {
  /* 健康度收集：变更总数 */
  healthMetrics.changes += 1;

  /* 必备文档 tasks.md 校验 */
  const hasTasks = files.includes(REQUIRED_DOC);
  if (!hasTasks) {
    issues.push({
      level: 'error',
      scope: `changes/${changeName}`,
      msg: `缺少必备文档「${REQUIRED_DOC}」`,
    });
  }

  /* 健康度收集：有 tasks.md 的变更计数 */
  if (hasTasks) {
    healthMetrics.changesWithTasks += 1;
  }

  /* 基线文档校验（proposal.md、design.md） */
  const missing = BASELINE_DOCS.filter((doc) => !files.includes(doc));
  if (missing.length > 0) {
    issues.push({
      level: 'warn',
      scope: `changes/${changeName}`,
      msg: `缺失基线文档: ${missing.join(', ')}`,
    });
  }

  /* proposal 需求追问段校验（检测 5 维度关键词） */
  if (files.includes('proposal.md')) {
    try {
      const proposalContent = await readFile(join(changeDir, 'proposal.md'), 'utf8');
      const missingKeywords = BRAINSTORM_KEYWORDS.filter((kw) => !proposalContent.includes(kw));
      if (missingKeywords.length >= 3) {
        issues.push({
          level: 'warn',
          scope: `changes/${changeName}`,
          msg: `proposal.md 缺少「需求追问」段落（缺失 ${missingKeywords.length}/5 维度：${missingKeywords.slice(0, 3).join('、')}...）`,
        });
      }
    } catch {
      /* 读取失败忽略，基线校验已覆盖 */
    }
  }

  /* 孤儿文档检测：无 tasks.md、无基线文档、无 specs/ 设计文档 */
  const hasBaseline = BASELINE_DOCS.some((doc) => files.includes(doc));
  let hasSpecs = false;
  const specsDir = join(changeDir, 'specs');
  if (existsSync(specsDir)) {
    const specStat = await stat(specsDir).catch(() => null);
    if (specStat && specStat.isDirectory()) {
      const specFiles = await safeReadDir(specsDir);
      hasSpecs = specFiles.some((f) => f.endsWith('.md'));
    }
  }
  if (!hasTasks && !hasBaseline && !hasSpecs) {
    healthMetrics.orphanChanges.push(`changes/${changeName}`);
  }

  /* 技术债命名校验（存在则必须为「tech-debt.md」） */
  const debtCandidates = files.filter((f) => /tech-?debt|技术债/i.test(f));
  const badDebt = debtCandidates.filter((f) => f !== TECH_DEBT_FILE);
  for (const bd of badDebt) {
    issues.push({
      level: 'warn',
      scope: `changes/${changeName}`,
      msg: `技术债文件命名不规范: "${bd}"，应为「${TECH_DEBT_FILE}」`,
    });
  }
}

/**
 * 主流程
 */
async function main() {
  console.log('📄 文档完整性校验开始...\n');

  const allDirs = await safeReadDir(DOCS_DIR);
  let changeCount = 0;

  for (const dir of allDirs) {
    const changeDir = join(DOCS_DIR, dir);
    if (!(await isDirectory(changeDir))) continue;
    /* 跳过下划线前缀与点前缀目录 */
    if (dir.startsWith('_') || dir.startsWith('.')) continue;

    const files = await safeReadDir(changeDir);
    await checkChange(changeDir, dir, files);
    changeCount += 1;
  }

  /* 分类统计 */
  const errors = issues.filter((i) => i.level === 'error');
  const warns = issues.filter((i) => i.level === 'warn');

  console.log(`扫描变更数: ${changeCount}`);
  console.log(
    `问题总数: ${issues.length}（错误 ${errors.length}，警告 ${warns.length}）\n`,
  );

  if (issues.length > 0) {
    for (const i of issues) {
      const tag = i.level === 'error'
        ? '\x1b[31m[ERROR]\x1b[0m'
        : '\x1b[33m[WARN] \x1b[0m';
      console.log(`${tag} ${i.scope}  ←  ${i.msg}`);
    }
    console.log('');
  }

  /* 健康度报告（仅 --report 模式输出，借鉴 Pulse doctor 理念） */
  if (REPORT_ONLY) {
    console.log('\x1b[36m━━━ 健康度报告 ━━━\x1b[0m\n');

    /* 计算健康度评分（0-100） */
    const completenessRate = healthMetrics.changes > 0
      ? Math.round((healthMetrics.changesWithTasks / healthMetrics.changes) * 100)
      : 100;
    const errorPenalty = Math.min(errors.length * 5, 30);
    const warnPenalty = Math.min(warns.length * 2, 20);
    const orphanPenalty = Math.min(healthMetrics.orphanChanges.length * 10, 30);
    const healthScore = Math.max(0, completenessRate - errorPenalty - warnPenalty - orphanPenalty);

    /* 评分等级颜色 */
    const scoreColor = healthScore >= 80 ? '\x1b[32m' : healthScore >= 50 ? '\x1b[33m' : '\x1b[31m';

    console.log(`整体健康度：${scoreColor}${healthScore}/100\x1b[0m`);
    console.log(`  变更数：${healthMetrics.changes}`);
    console.log(`  有 tasks.md 的变更：${healthMetrics.changesWithTasks}（完整率 ${completenessRate}%）`);
    console.log(`  新增错误：${errors.length}（扣 ${errorPenalty} 分）`);
    console.log(`  警告：${warns.length}（扣 ${warnPenalty} 分）`);

    /* 孤儿文档输出 */
    if (healthMetrics.orphanChanges.length > 0) {
      console.log(`\n\x1b[31m孤儿文档（${healthMetrics.orphanChanges.length} 个）：\x1b[0m`);
      console.log('  无 tasks.md、无基线文档、无 specs/ 设计文档的变更目录：');
      for (const orphan of healthMetrics.orphanChanges) {
        console.log(`    ❌ ${orphan}`);
      }
      console.log(`  → 扣 ${orphanPenalty} 分，建议归档或补充文档\n`);
    } else {
      console.log('  孤儿文档：无');
    }

    console.log('');
  }

  if (errors.length > 0 && !REPORT_ONLY) {
    console.error('\x1b[31m文档完整性校验未通过：发现新增 error，请修复上述 [ERROR] 项。\x1b[0m');
    process.exit(1);
  }
  console.log('\x1b[32m文档完整性校验完成。\x1b[0m');
}

await main();
