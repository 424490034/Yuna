/**
 * advisorRosterLoader — 审查员名册文件加载（IO 层）。
 *
 * 依次读取用户级与项目级 `.yuna/advisor.yml`，按同名后者覆盖前者合并；
 * 读取失败或文件缺失静默跳过，不影响主链路。
 */

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import { EMPTY_ROSTER_POLICY, advisorRosterEntryKey, parseAdvisorRoster, type AdvisorRoster } from './advisorRosterCore';

/** 名册文件名候选（yml 优先，yaml 兼容） */
const ROSTER_FILE_NAMES = ['advisor.yml', 'advisor.yaml'];

/** 空名册 */
const EMPTY_ROSTER: AdvisorRoster = { instructions: '', advisors: [], warnings: [], policy: EMPTY_ROSTER_POLICY };

/** 读取文件，缺失或失败返回空串 */
async function readIfExists(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

/** 合并名册：同身份（名称 + 作用域）后者覆盖，全局指令拼接，告警累计 */
export function mergeAdvisorRosters(base: AdvisorRoster, next: AdvisorRoster): AdvisorRoster {
  const byIdentity = new Map(base.advisors.map((entry) => [advisorRosterEntryKey(entry), entry]));
  for (const entry of next.advisors) {
    byIdentity.set(advisorRosterEntryKey(entry), entry);
  }
  return {
    instructions: [base.instructions, next.instructions].filter((item) => item.trim().length > 0).join('\n\n'),
    advisors: [...byIdentity.values()],
    warnings: [...base.warnings, ...next.warnings],
    policy: {
      enabled: next.policy.enabled ?? base.policy.enabled,
      reviewMode: next.policy.reviewMode || base.policy.reviewMode,
      autoUpgrade: {
        enabled: next.policy.autoUpgrade.enabled ?? base.policy.autoUpgrade.enabled,
        minChangedLines: next.policy.autoUpgrade.minChangedLines ?? base.policy.autoUpgrade.minChangedLines,
        minChangedFiles: next.policy.autoUpgrade.minChangedFiles ?? base.policy.autoUpgrade.minChangedFiles,
        minRequestChars: next.policy.autoUpgrade.minRequestChars ?? base.policy.autoUpgrade.minRequestChars,
      },
    },
  };
}

/**
 * 加载审查员名册：用户级 `.yuna/advisor.yml` → 项目级 `.yuna/advisor.yml`。
 * @param workspaceRoot 工作区根目录
 * @param options.homeDir 用户主目录覆盖（测试隔离用）
 */
export async function loadAdvisorRoster(
  workspaceRoot: string,
  options?: { homeDir?: string },
): Promise<AdvisorRoster> {
  const homeDir = options?.homeDir ?? homedir();
  const roots = [path.join(homeDir, '.yuna'), path.join(path.resolve(workspaceRoot), '.yuna')];
  let roster = EMPTY_ROSTER;
  for (const dir of roots) {
    for (const name of ROSTER_FILE_NAMES) {
      const content = await readIfExists(path.join(dir, name));
      if (content.trim()) {
        roster = mergeAdvisorRosters(roster, parseAdvisorRoster(content));
      }
    }
  }
  return roster;
}
