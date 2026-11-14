/**
 * workspaceImportGuards — 仓外导入覆盖落盘的安全辅助（纯 Node IO，可单测）。
 *
 * 覆盖语义：先复制到目标同目录的临时名，复制成功后再原子替换目标；
 * 任一步失败都会清理临时产物并尽量保留原目标，禁止先删除后复制的破坏性顺序。
 */

import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/** 临时产物前缀（同目录隐藏名，避免与用户条目撞名） */
export const IMPORT_TEMP_PREFIX = '.yuna-import-';

/**
 * 解析覆盖白名单：只有列出的条目名允许覆盖。
 * @param value 请求载荷中的 overwriteNames 原始值
 */
export function parseOverwriteNames(value: unknown): Set<string> {
  if (!Array.isArray(value)) {
    return new Set<string>();
  }
  /** 合法条目名（去空白后非空） */
  const names = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  return new Set(names);
}

/**
 * 判断两个路径解析后是否指向同一位置。
 * @param left 绝对路径
 * @param right 绝对路径
 */
export function isSameResolvedPath(left: string, right: string): boolean {
  return path.resolve(left) === path.resolve(right);
}

/**
 * 构造临时/备份路径：文件保留扩展名，目录不带扩展名。
 * @param dirAbs 目标所在目录绝对路径
 * @param finalName 目标条目名
 * @param kind temp=复制中的临时产物；backup=被替换前的原目标备份
 * @param token 随机令牌（测试注入）
 */
export function buildImportTempPath(
  dirAbs: string,
  finalName: string,
  kind: 'temp' | 'backup',
  token: string = randomUUID(),
): string {
  // info 仅临时文件保留扩展名，便于复制链路按扩展名处理
  const ext = kind === 'temp' ? path.extname(finalName) : '';
  /** 产物角色标记 */
  const tag = kind === 'temp' ? 'work' : 'old';
  return path.join(dirAbs, `${IMPORT_TEMP_PREFIX}${tag}-${token}${ext}`);
}

/** 覆盖替换参数 */
export type CopyEntryWithReplaceParams = {
  /** 最终目标绝对路径 */
  targetAbs: string;
  /** 将源复制到给定临时绝对路径（调用方决定普通复制或分片复制） */
  copyTo: (tempAbs: string) => Promise<void>;
  /** 随机令牌（测试注入；同一批次内需唯一） */
  token?: string;
};

/** 覆盖替换结果 */
export type CopyEntryWithReplaceResult = {
  /** 目标原先是否存在（true 表示发生了覆盖替换） */
  replacedExisting: boolean;
};

/** 安全删除临时产物（尽力而为） */
async function removeQuietly(absPath: string): Promise<void> {
  await fs.rm(absPath, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * 复制到临时名后原子替换目标。
 *
 * 步骤：复制 → 目标存在则改名为备份 → 临时名改名为目标 → 删除备份；
 * 改名失败时恢复备份（保留原目标），临时产物在 finally 前清理。
 * @param params 目标路径与复制实现
 */
export async function copyEntryWithAtomicReplace(
  params: CopyEntryWithReplaceParams,
): Promise<CopyEntryWithReplaceResult> {
  const { targetAbs, copyTo, token = randomUUID() } = params;
  /** 目标所在目录 */
  const dirAbs = path.dirname(targetAbs);
  /** 目标条目名 */
  const finalName = path.basename(targetAbs);
  /** 复制中的临时产物 */
  const tempAbs = buildImportTempPath(dirAbs, finalName, 'temp', token);
  /** 原目标备份（替换成功后才删除） */
  const backupAbs = buildImportTempPath(dirAbs, finalName, 'backup', token);
  /** 备份是否仍存在（需在退出前清理或恢复） */
  let backupPending = false;
  try {
    await copyTo(tempAbs);
    // info 复制完成前不触碰原目标：此时失败仅清理临时产物
    const replacedExisting = existsSync(targetAbs);
    if (replacedExisting) {
      await fs.rename(targetAbs, backupAbs);
      backupPending = true;
    }
    try {
      await fs.rename(tempAbs, targetAbs);
    } catch (err) {
      // info 替换失败：把原目标挪回原位，保证用户文件不丢
      if (backupPending) {
        try {
          await fs.rename(backupAbs, targetAbs);
          backupPending = false;
        } catch {
          // info 恢复也失败时保留备份并显式告知位置，避免静默丢数据
          throw new Error(
            `${err instanceof Error ? err.message : String(err)}; original kept at ${backupAbs}`,
          );
        }
      }
      throw err;
    }
    if (backupPending) {
      await removeQuietly(backupAbs);
      backupPending = false;
    }
    return { replacedExisting };
  } catch (err) {
    await removeQuietly(tempAbs);
    // info 备份仍未复位时保留在原位，错误信息已携带其路径
    throw err;
  }
}
