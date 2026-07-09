/**
 * Review 门禁 profile 脚本（吸收 Pulse `review_profile` 能力）
 *
 * Pulse CI 集成：与 `pulse review <name>` 互补。`pulse review` 创建审查骨架，
 * 本脚本基于 .pulse.yaml 的 review_profile 输出完整审查清单。
 *
 * 根据变更的 review_profile 输出对应的评审检查清单，供 PR 评审时使用。
 *
 * 用法：
 *   pnpm run docs:review <变更名>                   # 输出当前 profile 的检查清单
 *   pnpm run docs:review <变更名> --profile strict  # 临时使用指定 profile（不修改 yaml）
 *   pnpm run docs:review <变更名> --set strict      # 永久设置变更的 review_profile
 *
 * 退出码：0 成功，1 失败
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readChangeState,
  writeChangeState,
  VALID_REVIEW_PROFILES,
  REVIEW_PROFILE_LABELS,
} from './lib/change-state.mjs';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const CHANGES_DIR = join(ROOT, 'openspec', 'changes');

/* 命令行参数解析 */
const args = process.argv.slice(2);
const setMode = args.findIndex((a) => a === '--set');
const profileIdx = args.findIndex((a) => a === '--profile');

const targets = args.filter((a) => !a.startsWith('--'));
const setProfile = setMode !== -1 ? args[setMode + 1] : null;
const tempProfile = profileIdx !== -1 ? args[profileIdx + 1] : null;

/* 各 profile 的检查清单 */
const CHECKLISTS = {
  standard: [
    '实现与设计文档一致，无偏差',
    '验收标准全部满足',
    '无 any 类型',
    'pnpm run lint 通过',
    'pnpm run typecheck 通过',
    '至少 1 名必须审查人已通过',
  ],
  strict: [
    '─── standard 全部项 ───',
    '至少 2 名审查人已通过',
    '所有 🟡 建议已有结论（修复或说明理由）',
    '测试覆盖率达标（utils/hooks ≥ 50%）',
    '边界情况全部已处理',
    '无遗留的调试代码、console.log、注释掉的代码',
  ],
  security: [
    '─── standard 全部项 ───',
    '用户输入已做校验和防注入处理',
    '无敏感信息硬编码（API Key / 密码 / Token）',
    '权限校验完整',
    'IPC 通信有参数验证',
    'SQL 查询使用参数化（无字符串拼接）',
  ],
  architecture: [
    '─── standard 全部项 ───',
    '依赖方向正确（renderer → main 单向）',
    '模块边界清晰，无跨层直接调用',
    '接口契约与 specs/interface.md 一致',
    '向后兼容（无 breaking change 或有迁移方案）',
    '新增依赖经过选型对比（有决策记录）',
  ],
};

/**
 * 输出检查清单
 * @param {string} changeName - 变更名
 * @param {string} profile - profile 名称
 * @param {boolean} isTemp - 是否为临时模式
 */
function printChecklist(changeName, profile, isTemp) {
  const label = REVIEW_PROFILE_LABELS[profile] || profile;
  const items = CHECKLISTS[profile] || CHECKLISTS.standard;

  console.log(`\n📋 评审门禁 — ${changeName}`);
  console.log(`   Profile: \x1b[36m${profile}\x1b[0m（${label}）${isTemp ? ' \x1b[33m[临时]\x1b[0m' : ''}\n`);

  console.log('  检查清单：');
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.startsWith('───')) {
      console.log(`  \x1b[2m${item}\x1b[0m`);
    } else {
      console.log(`  ${i + 1 > 9 ? '' : ' '}${String(i + 1).padStart(2, ' ')}. [ ] ${item}`);
    }
  }

  console.log('\n  复制以上清单到 PR 描述中使用。\n');
}

/**
 * 主流程
 */
async function main() {
  /* 参数校验 */
  if (targets.length === 0) {
    console.error('\x1b[31m用法：pnpm run docs:review <变更名> [--profile <profile>] [--set <profile>]');
    console.error(`     合法 profile：${VALID_REVIEW_PROFILES.join(' / ')}\x1b[0m`);
    process.exit(1);
  }

  const changeName = targets[0];
  const changeDir = join(CHANGES_DIR, changeName);

  /* 校验变更目录存在 */
  if (!existsSync(changeDir)) {
    console.error(`\x1b[31m变更目录不存在：changes/${changeName}\x1b[0m`);
    process.exit(1);
  }

  /* --set 模式：永久修改 review_profile */
  if (setProfile) {
    if (!VALID_REVIEW_PROFILES.includes(setProfile)) {
      console.error(`\x1b[31m非法 profile：${setProfile}`);
      console.error(`合法值：${VALID_REVIEW_PROFILES.join(' / ')}\x1b[0m`);
      process.exit(1);
    }

    await writeChangeState(changeDir, { review_profile: setProfile });
    console.log(`\x1b[32m✅ 已将 ${changeName} 的 review_profile 设置为 "${setProfile}"`);
    console.log(`   ${REVIEW_PROFILE_LABELS[setProfile]}\x1b[0m\n`);
    printChecklist(changeName, setProfile, false);
    return;
  }

  /* 读取当前 profile（或使用临时 profile） */
  const state = await readChangeState(changeDir);
  const currentProfile = tempProfile || state?.review_profile || 'standard';

  /* 校验临时 profile 合法性 */
  if (tempProfile && !VALID_REVIEW_PROFILES.includes(tempProfile)) {
    console.error(`\x1b[31m非法 profile：${tempProfile}`);
    console.error(`合法值：${VALID_REVIEW_PROFILES.join(' / ')}\x1b[0m`);
    process.exit(1);
  }

  /* 输出检查清单 */
  printChecklist(changeName, currentProfile, !!tempProfile);

  /* 如果有状态文件，显示当前 profile */
  if (state && !tempProfile) {
    console.log(`   （来源：.pulse.yaml）`);
  } else if (!state) {
    console.log(`   （来源：默认值，建议创建 .pulse.yaml）`);
  }
}

await main();
