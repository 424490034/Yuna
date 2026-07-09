/**
 * 活跃变更状态查询脚本（借鉴 OpenSpec `openspec list` + impetus `impetus status`）
 *
 * 优先读取 `.change.yaml` 状态文件（支持断点恢复），不存在时降级到 tasks.md 推断。
 *
 * 与 docs:dashboard 的区别：
 *   - dashboard：全局完成度统计（含已完成，按完成率排序，宏观视图）
 *   - status：只看活跃变更，聚焦"下一步该做什么"（微观行动视图）
 *
 * 输出内容：
 *   1. 活跃变更清单（排除已归档 / 已完成）
 *   2. 每个变更的当前阶段 + 推荐下一步动作 + 数据来源标识（yaml/manual）
 *   3. 被阻塞的变更（标注阻塞项）
 *
 * 用法：
 *   pnpm run docs:status
 *
 * 退出码：恒为 0（仅报告，不阻断）
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readChangeState } from './lib/change-state.mjs';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const DOCS_DIR = join(ROOT, 'openspec', 'changes');

/* 基线设计文档清单（判断变更设计阶段是否完成） */
const DESIGN_DOCS = [
  'proposal.md',
  'design.md',
  'specs/interface.md',
  'specs/testing.md',
  'specs/ui-design.md',
];

/* tasks.md 状态正则（降级推断用） */
const DONE_REGEX = /✅|已完成|验收通过/i;
const DOING_REGEX = /🔄|开发中|进行中|in progress/i;
const DESIGNING_REGEX = /📋.*设计|设计中|待开发|待评审|待启动/i;
const TODO_REGEX = /📋|待开始|未开始|pending/i;
const BLOCKED_REGEX = /⛔|阻塞|blocked|block/i;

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
 * 安全读取文件内容
 * @param {string} filePath - 文件路径
 * @returns {Promise<string>} 文件内容（读取失败返回空串）
 */
async function safeReadFile(filePath) {
  if (!existsSync(filePath)) return '';
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

/**
 * 检查变更目录中缺失的设计文档
 * @param {string} changeDir - 变更目录绝对路径
 * @returns {Promise<string[]>} 缺失的设计文档列表
 */
async function getMissingDesignDocs(changeDir) {
  const missing = [];
  for (const doc of DESIGN_DOCS) {
    if (!existsSync(join(changeDir, doc))) {
      missing.push(doc);
    }
  }
  return missing;
}

/**
 * 从 tasks.md 内容推断阶段（降级路径，无 .change.yaml 时使用）
 * @param {string} changeDir - 变更目录绝对路径
 * @param {string} tasksContent - tasks.md 内容
 * @returns {Promise<{stage: string, nextAction: string, detail: string}>}
 */
async function inferStageFromTasks(changeDir, tasksContent) {
  /* 1. 优先从 tasks.md 的状态标记推断 */
  if (DONE_REGEX.test(tasksContent)) {
    return { stage: 'done', nextAction: '无需操作', detail: '已完成' };
  }

  /* 2. 检查设计文档完整度 */
  const missingDesign = await getMissingDesignDocs(changeDir);

  /* 3. 检查是否存在 tasks.md */
  const hasTasks = existsSync(join(changeDir, 'tasks.md'));
  if (!hasTasks && missingDesign.length === DESIGN_DOCS.length) {
    return {
      stage: 'unknown',
      nextAction: '需创建 tasks.md 或补充设计文档',
      detail: '无任何产出物',
    };
  }

  /* 4. 设计阶段判定 */
  if (missingDesign.length >= 3) {
    return {
      stage: 'designing',
      nextAction: `补充缺失设计文档：${missingDesign.slice(0, 3).join('、')}`,
      detail: `设计中（缺 ${missingDesign.length}/${DESIGN_DOCS.length} 份文档）`,
    };
  }

  /* 5. 评审门控判定（设计文档齐全但未开始开发） */
  if (DESIGNING_REGEX.test(tasksContent) || TODO_REGEX.test(tasksContent)) {
    if (missingDesign.length > 0) {
      return {
        stage: 'design-review',
        nextAction: `补充 ${missingDesign.join('、')} 后申请评审门控`,
        detail: '设计完成度不足，待评审',
      };
    }
    return {
      stage: 'awaiting-review',
      nextAction: '提交用户评审门控，通过后开始开发',
      detail: '设计文档齐全，待评审门控',
    };
  }

  /* 6. 开发中判定 */
  if (DOING_REGEX.test(tasksContent)) {
    /* 提取最后一个进行中的任务名 */
    const taskMatch = tasksContent.match(/🔄[^\n|]*?\|?\s*([^\n|]+)/);
    const currentTask = taskMatch ? taskMatch[1].trim() : '';
    return {
      stage: 'developing',
      nextAction: currentTask ? `继续开发：${currentTask}` : '继续按任务清单开发',
      detail: '开发中',
    };
  }

  /* 7. 阻塞判定 */
  if (BLOCKED_REGEX.test(tasksContent)) {
    const blockMatch = tasksContent.match(/⛔[^\n]*?([^\n]+)/);
    const blockReason = blockMatch ? blockMatch[1].trim() : '原因未知';
    return {
      stage: 'blocked',
      nextAction: `解除阻塞：${blockReason}`,
      detail: `阻塞中（${blockReason}）`,
    };
  }

  /* 8. 默认：有进度文档但无法明确推断 */
  return {
    stage: 'unknown',
    nextAction: '检查 tasks.md，更新状态标记',
    detail: '状态不明确',
  };
}

/**
 * 从 .change.yaml 读取阶段（优先路径）
 * @param {string} changeDir - 变更目录绝对路径
 * @param {string} tasksContent - tasks.md 内容（用于补充上下文）
 * @returns {Promise<{stage: string, nextAction: string, detail: string} | null>}
 */
async function inferStageFromYaml(changeDir, tasksContent) {
  const state = await readChangeState(changeDir);
  if (!state) return null;

  /* yaml 阶段到展示阶段的映射 */
  const phaseMap = {
    proposing: {
      stage: 'designing',
      nextAction: '撰写 proposal.md（产品需求提案）',
      detail: '提案中',
    },
    designing: async () => {
      const missing = await getMissingDesignDocs(changeDir);
      if (missing.length > 0) {
        return {
          stage: 'designing',
          nextAction: `补充设计文档：${missing.join('、')}`,
          detail: `设计中（缺 ${missing.length}/${DESIGN_DOCS.length} 份）`,
        };
      }
      return {
        stage: 'designing',
        nextAction: '设计文档已齐全，可推进到 awaiting-review',
        detail: '设计中（文档齐全）',
      };
    },
    'awaiting-review': {
      stage: 'awaiting-review',
      nextAction: '提交用户评审门控，通过后开始开发',
      detail: '待评审门控',
    },
    developing: () => {
      /* 尝试从 tasks.md 提取当前任务 */
      const taskMatch = tasksContent.match(/🔄[^\n|]*?\|?\s*([^\n|]+)/);
      const currentTask = taskMatch ? taskMatch[1].trim() : '';
      return {
        stage: 'developing',
        nextAction: currentTask ? `继续开发：${currentTask}` : '继续按 tasks.md 开发',
        detail: '开发中',
      };
    },
    verifying: {
      stage: 'verifying',
      nextAction: '执行功能验收 + 集成验收，通过后标记 verified: true',
      detail: '验证中',
    },
    done: {
      stage: 'done',
      nextAction: state.archived ? '已归档' : '可执行 docs:archive 归档',
      detail: state.archived ? '已完成并归档' : '已完成（未归档）',
    },
  };

  const entry = phaseMap[state.phase];
  if (!entry) return null;

  /* 支持函数或对象 */
  if (typeof entry === 'function') {
    return await entry();
  }
  return entry;
}

/**
 * 扫描活跃变更
 * @returns {Promise<Array>} 活跃变更列表
 */
async function scanActiveChanges() {
  const subdirs = await safeReadDir(DOCS_DIR);
  const actives = [];

  for (const sub of subdirs) {
    const changeDir = join(DOCS_DIR, sub);
    if (!(await isDirectory(changeDir))) continue;
    /* 跳过下划线前缀与点前缀目录 */
    if (sub.startsWith('_') || sub.startsWith('.')) continue;

    const tasksContent = await safeReadFile(join(changeDir, 'tasks.md'));

    /* 优先尝试 yaml，失败降级到 tasks.md 推断 */
    const yamlResult = await inferStageFromYaml(changeDir, tasksContent);
    const stageInfo = yamlResult || await inferStageFromTasks(changeDir, tasksContent);
    const source = yamlResult ? 'yaml' : 'manual';

    /* 读取 archived 标记（仅 yaml 路径有此字段） */
    const state = await readChangeState(changeDir);
    if (state?.archived) continue;

    /* 排除已完成的 */
    if (stageInfo.stage === 'done' && !state?.archived) {
      /* 未归档的 done 仍算活跃（待归档），保留 */
    } else if (stageInfo.stage === 'done') {
      continue;
    }

    actives.push({
      name: sub,
      source,
      govTag: state?.governance ? `[${state.governance}]` : '',
      ...stageInfo,
    });
  }

  return actives;
}

/**
 * 主流程
 */
async function main() {
  console.log('🔍 活跃变更状态查询\n');
  console.log('='.repeat(100));

  const allActives = await scanActiveChanges();

  if (allActives.length === 0) {
    console.log('\n✅ 无活跃变更，所有变更均已完成或已归档。\n');
    return;
  }

  /* 按阶段分组 */
  const groups = {
    blocked: { label: '⛔ 阻塞', items: [], color: '\x1b[31m' },
    developing: { label: '🔄 开发中', items: [], color: '\x1b[32m' },
    verifying: { label: '🔬 验证中', items: [], color: '\x1b[36m' },
    'awaiting-review': { label: '🕐 待评审门控', items: [], color: '\x1b[33m' },
    'design-review': { label: '📝 设计待补全', items: [], color: '\x1b[33m' },
    designing: { label: '📐 设计中', items: [], color: '\x1b[34m' },
    done: { label: '✅ 已完成（待归档）', items: [], color: '\x1b[35m' },
    unknown: { label: '❓ 状态不明', items: [], color: '\x1b[37m' },
  };

  for (const a of allActives) {
    const group = groups[a.stage] || groups.unknown;
    group.items.push(a);
  }

  /* 输出各组 */
  const groupOrder = ['blocked', 'developing', 'verifying', 'awaiting-review', 'design-review', 'designing', 'done', 'unknown'];
  for (const key of groupOrder) {
    const g = groups[key];
    if (g.items.length === 0) continue;

    console.log(`\n${g.color}${g.label}（${g.items.length}）\x1b[0m`);
    console.log('-'.repeat(100));
    for (const item of g.items) {
      const sourceTag = item.source === 'yaml' ? '\x1b[2m[.change.yaml]\x1b[0m' : '\x1b[2m[tasks.md]\x1b[0m';
      const governanceTag = item.govTag ? ` \x1b[2m${item.govTag}\x1b[0m` : '';
      console.log(`  changes/${item.name}  ${sourceTag}${governanceTag}`);
      console.log(`    状态：${item.detail}`);
      console.log(`    下一步：${g.color}${item.nextAction}\x1b[0m\n`);
    }
  }

  /* 汇总 */
  console.log('='.repeat(100));
  const yamlCount = allActives.filter((a) => a.source === 'yaml').length;
  console.log(
    `\n汇总：活跃变更 ${allActives.length} 个` +
      `（阻塞 ${groups.blocked.items.length} | 开发中 ${groups.developing.items.length} | ` +
      `验证中 ${groups.verifying.items.length} | 待评审 ${groups['awaiting-review'].items.length} | ` +
      `设计中 ${groups.designing.items.length + groups['design-review'].items.length} | ` +
      `待归档 ${groups.done.items.length}）\n` +
      `数据源：.change.yaml ${yamlCount}/${allActives.length}，其余降级到 tasks.md 推断\n`,
  );
}

await main();

