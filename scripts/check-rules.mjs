/**
 * 规范源防复发校验脚本
 *
 * 校验目标：
 *   1. 禁止在 IDE 私有规则目录（.trae/rules/、.claude/rules/、.cursor/rules/、.opencode/rules/）
 *      重新新增与 docs/rules/ 重复的项目流程规则文件
 *   2. 仅允许 IDE 命令行为定义文件存在（白名单：trae-plan.md、trae-spec.md、README.md）
 *   3. .opencode/AGENTS.md 是 OpenCode 平台原生约定，不在本脚本监控范围
 *   4. 校验 docs/rules/ 下核心流程规则文件存在（防止误删导致规范源缺失）
 *
 * 规范源架构（拆分后）：
 *   - AGENTS.md：核心编码规范（始终加载）
 *   - docs/rules/*.md：流程规范（按需引用）
 *   - IDE 私有目录：仅命令行为定义，必须引用回 docs/rules/
 *
 * 用法：
 *   pnpm run rules:check
 *
 * 退出码：0 通过，1 失败
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, spawnSync } from 'node:child_process';

/* 当前文件所在目录 */
const __dirname = fileURLToPath(new URL('.', import.meta.url));
/* 项目根目录 */
const ROOT = resolve(__dirname, '..');

/**
 * 检查文件是否被 .gitignore 忽略（仅在 git 仓库中生效）
 * @param {string} absPath - 文件绝对路径
 * @returns {boolean} 是否被忽略
 */
function isGitignored(absPath) {
  try {
    const relPath = absPath.startsWith(ROOT) ? absPath.slice(ROOT.length + 1) : absPath;
    const result = execSync(`git check-ignore "${relPath}"`, {
      cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    return result.length > 0;
  } catch {
    /* git check-ignore 非零退出 = 未被忽略 */
    return false;
  }
}

/* 受监控的 IDE 私有规则目录（多平台中立覆盖） */
const RULES_DIRS = ['.trae/rules', '.claude/rules', '.cursor/rules', '.opencode/rules'];

/* 白名单：允许在 IDE 私有规则目录中存在的文件名（小写匹配） */
const ALLOWED_FILES = new Set(['readme.md', 'trae-plan.md', 'trae-spec.md', 'idea-phase-guard.md', 'idea-phase-guard.mdc', '.gitkeep']);

/* docs/rules/ 下文件的一级标题（出现即视为重复规则，用于检测 IDE 目录是否复制了流程规则） */
const DUPLICATE_MARKERS = [
  '# 需求管理与评审规则',
  '# 角色门控与治理模式',
  '# 迭代管理规则',
  '# 开发流程规则',
  '# 分支管理规则',
  '# 代码评审与验收规则',
  '# 规范治理与文档治理规则',
  '# 团队协作指南与双平台托管',
];

/* docs/rules/ 下必须存在的核心流程规则文件（防止误删导致规范源缺失） */
const DOCS_RULES_REQUIRED = [
  'README.md',
  'requirements.md',
  'governance.md',
  'iteration.md',
  'development.md',
  'branch.md',
  'review-acceptance.md',
  'doc-governance.md',
  'team-onboarding.md',
];

/* AGENTS.md 中必须保留的核心章节标题（防止误删导致编码规范缺失） */
const AGENTS_CORE_SECTIONS = [
  '## Coding Style',
  '## Never 规则',
  '## 流程规范索引',
];

/**
 * 安全读取目录内容，目录不存在返回空数组
 * @param {string} dir - 目录绝对路径
 * @returns {Promise<string[]>} 文件名数组
 */
async function safeReadDir(dir) {
  if (!existsSync(dir)) return [];
  try {
    const stats = await stat(dir);
    if (!stats.isDirectory()) return [];
    return await readdir(dir);
  } catch {
    return [];
  }
}

/**
 * 检查文件内容是否包含与 docs/rules/ 重复的规则标记
 * @param {string} filePath - 文件绝对路径
 * @returns {Promise<string[]>} 命中的重复标记列表
 */
async function checkDuplicateContent(filePath) {
  try {
    const content = await readFile(filePath, 'utf8');
    return DUPLICATE_MARKERS.filter((marker) => content.includes(marker));
  } catch {
    return [];
  }
}

/**
 * 校验 docs/rules/ 下核心流程规则文件是否齐全
 * @returns {Promise<string[]>} 缺失的文件名列表
 */
async function checkDocsRulesIntegrity() {
  const docsRulesDir = join(ROOT, 'docs', 'rules');
  const missing = [];
  for (const file of DOCS_RULES_REQUIRED) {
    const absPath = join(docsRulesDir, file);
    if (!existsSync(absPath)) {
      missing.push(`docs/rules/${file}`);
    }
  }
  return missing;
}

/**
 * 校验 AGENTS.md 保留的核心章节是否齐全
 * @returns {Promise<string[]>} 缺失的核心章节标题列表
 */
async function checkAgentsCoreSections() {
  const agentsPath = join(ROOT, 'AGENTS.md');
  try {
    const content = await readFile(agentsPath, 'utf8');
    return AGENTS_CORE_SECTIONS.filter((section) => !content.includes(section));
  } catch {
    return AGENTS_CORE_SECTIONS;
  }
}

/**
 * 运行 Yuna 面板深链检查（主应用仅允许从 features/yuna/panelEntry 引入）
 * @returns {{passed: boolean}} 检查结果
 */
function runYunaDeepImportCheck() {
  /* 使用 node 执行 tsx 包内 CLI，避免 Windows 下 spawn .cmd 的平台差异 */
  const tsxCli = join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = join(ROOT, 'scripts', 'check-yuna-deep-import.ts');
  if (!existsSync(tsxCli)) {
    console.error(`[rules:check] 无法运行 Yuna 深链检查：未找到 ${tsxCli}`);
    return { passed: false };
  }
  const result = spawnSync(process.execPath, [tsxCli, script], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  /* 区分进程启动失败（如 tsx 缺失、权限问题）与检查本身失败 */
  if (result.error) {
    console.error(`[rules:check] 无法启动 Yuna 深链检查：${result.error.message}`);
    return { passed: false };
  }
  if (result.status !== 0) {
    console.error(`[rules:check] Yuna 深链检查失败，退出码 ${result.status ?? 'unknown'}`);
    return { passed: false };
  }
  return { passed: true };
}

/**
 * 主校验流程
 * @returns {Promise<{passed: boolean, violations: Array}>} 校验结果
 */
async function main() {
  const violations = [];

  for (const relDir of RULES_DIRS) {
    const absDir = join(ROOT, relDir);
    const files = await safeReadDir(absDir);

    for (const file of files) {
      const lowerName = file.toLowerCase();
      const absPath = join(absDir, file);

      /* 跳过目录与子目录 */
      const stats = await stat(absPath).catch(() => null);
      if (!stats || stats.isDirectory()) continue;

      /* 跳过被 .gitignore 忽略的文件 */
      if (isGitignored(absPath)) continue;

      /* 白名单放行 */
      if (ALLOWED_FILES.has(lowerName)) {
        continue;
      }

      /* 非白名单文件：进一步检查内容是否与 docs/rules/ 重复 */
      const dupMarkers = await checkDuplicateContent(absPath);
      violations.push({
        file: `${relDir}/${file}`,
        reason: dupMarkers.length > 0 ? `包含重复规则标记: ${dupMarkers.join(', ')}` : '非白名单文件',
      });
    }
  }

  /* 校验 docs/rules/ 核心流程规则文件齐全 */
  const missingRules = await checkDocsRulesIntegrity();
  for (const missing of missingRules) {
    violations.push({
      file: missing,
      reason: '核心流程规则文件缺失（规范源不完整）',
    });
  }

  /* 校验 AGENTS.md 核心章节齐全 */
  const missingSections = await checkAgentsCoreSections();
  if (missingSections.length > 0) {
    violations.push({
      file: 'AGENTS.md',
      reason: `核心章节缺失: ${missingSections.join(', ')}`,
    });
  }

  /* 校验主应用仅从 panelEntry 引用 Yuna 面板 */
  const deepImportResult = runYunaDeepImportCheck();
  if (!deepImportResult.passed) {
    violations.push({
      file: 'src/renderer/src',
      reason: '存在 Yuna 面板深链引用（仅允许 features/yuna/panelEntry）',
    });
  }

  /* 热路径黑名单校验（子进程挂入：策略事件总线禁止挂点流式内环，校验脚本自带退出码） */
  const hotpath = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-strategy-hotpath.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (hotpath.status !== 0) {
    violations.push({
      file: 'scripts/check-strategy-hotpath.mjs',
      reason: '热路径黑名单校验未通过（热路径文件出现 strategy-events 引用）',
    });
  }

  /* 输出结果 */
  if (violations.length === 0) {
    console.log('\x1b[32m[rules:check] 通过：规范源完整，未发现重复规则文件。\x1b[0m');
    return { passed: true, violations };
  }

  console.error('\x1b[31m[rules:check] 失败：发现以下问题：\x1b[0m');
  for (const v of violations) {
    console.error(`  - ${v.file}  ← ${v.reason}`);
  }
  console.error('');
  console.error('修复建议：');
  console.error('  - IDE 私有目录仅允许命令行为定义（trae-plan.md / trae-spec.md），流程规则统一维护在 docs/rules/');
  console.error('  - docs/rules/ 下核心文件缺失时，从 Git 历史恢复或重新创建')
  console.error('  - AGENTS.md 必须保留 Coding Style、Never 规则、流程规范索引三个核心章节');
  return { passed: false, violations };
}

const result = await main();
if (!result.passed) {
  process.exit(1);
}
