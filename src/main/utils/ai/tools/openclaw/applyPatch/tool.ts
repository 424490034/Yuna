import * as z from 'zod';
import fs from 'node:fs/promises';
import nodePath from 'node:path';
import { randomUUID } from 'node:crypto';
import { withFileLock } from '@deepseek-ai/dsh-atomic-write';
import {
	fileOperation,
	type FileOperationEnv,
} from '@deepseek-ai/dsh-util-file-operations';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { writeFileAtomically } from '../../../../aiRuntime/core/atomicFile';
import { resolvePath } from '../utils/workspace';
import { toFileRefText } from '../utils/fileRef';
import {
	applyDshPatchText,
	parseApplyPatchHunks,
} from './dshPatchCore';

/**
 * ApplyPatch 工具参数 Schema
 */
export const applyPatchSchema = z.object({
  filePath: z.string().describe('要应用补丁的文件绝对路径'),
  patch: z.string().describe('补丁内容（unified diff 或批量补丁格式）'),
  strip: z.number().default(1).describe('路径前缀去除层数，默认 1'),
  dryRun: z.boolean().optional().describe('是否只预览不实际应用，默认 false'),
  reverse: z.boolean().optional().describe('是否反向应用补丁（撤销），默认 false'),
  backup: z.boolean().optional().describe('是否创建备份文件，默认 true'),
  encoding: z.string().optional().describe('文件编码，默认 utf-8'),
  maxFileSize: z.number().default(10 * 1024 * 1024).describe('最大文件大小限制（字节），默认 10MB'),
});

/**
 * ApplyPatch 工具参数类型
 */
export type ApplyPatchParams = z.infer<typeof applyPatchSchema>;

/** 判断编码是否可直接使用官方 UTF-8 文件操作链 */
function isUtf8Encoding(encoding: string): boolean {
	const normalized = encoding.trim().toLowerCase().replace(/_/g, '-');
	return normalized === 'utf-8' || normalized === 'utf8';
}

/** 创建官方文件操作环境 */
function createFileOperationEnv(): FileOperationEnv {
	return {
		fs,
		path: nodePath,
		platform: process.platform,
		cwd: process.cwd(),
	};
}

/** 创建补丁前备份并返回备份路径 */
async function createPatchBackup(resolvedPath: string, realPath: string): Promise<string> {
	const backupPath = `${resolvedPath}.backup-${Date.now()}-${randomUUID().slice(0, 8)}`;
	await fs.copyFile(realPath, backupPath);
	return backupPath;
}

/** 旧编码路径使用文件锁、版本复核与原子发布，保持非 UTF-8 文件兼容 */
async function applyLegacyEncodedPatch(input: {
	resolvedPath: string;
	realPath: string;
	hunks: ReturnType<typeof parseApplyPatchHunks>;
	dryRun: boolean;
	backup: boolean;
	encoding: BufferEncoding;
}): Promise<{
	success: boolean;
	error?: string;
	dryRun?: boolean;
	filePath: string;
	hunksApplied?: number;
	oldLineCount?: number;
	newLineCount?: number;
	preview?: string;
	message?: string;
	file?: string;
}> {
	const { resolvedPath, realPath, hunks, dryRun, backup, encoding } = input;
	return withFileLock(realPath, async () => {
		const env = createFileOperationEnv();
		const before = await fileOperation({ op: 'stat', path: realPath }, env);
		if (!before || before.type !== 'file') {
			return { success: false, error: '指定路径不是文件', filePath: resolvedPath };
		}
		const raw = await fs.readFile(realPath, { encoding });
		const crlf = raw.includes('\r\n');
		const normalized = raw.replace(/\r\n?/g, '\n');
		const applied = applyDshPatchText(normalized, hunks);
		if (!applied.ok) {
			return { success: false, error: applied.error, filePath: resolvedPath };
		}
		const outputText = crlf ? applied.after.replace(/\n/g, '\r\n') : applied.after;
		const oldLineCount = raw.split('\n').length;
		const newLineCount = outputText.split('\n').length;
		if (dryRun) {
			return {
				success: true,
				dryRun: true,
				filePath: resolvedPath,
				hunksApplied: hunks.length,
				oldLineCount,
				newLineCount,
				preview: outputText.split('\n').slice(0, 50).join('\n'),
				message: `将应用 ${hunks.length} 个补丁块`,
			};
		}
		if (backup) {
			await createPatchBackup(resolvedPath, realPath);
		}
		const current = await fileOperation({ op: 'stat', path: realPath }, env);
		if (!current || current.version !== before.version) {
			return { success: false, error: '调用期间文件已变化，补丁未写入', filePath: resolvedPath };
		}
		await writeFileAtomically(realPath, Buffer.from(outputText, encoding));
		return {
			success: true,
			filePath: resolvedPath,
			file: toFileRefText({ absolutePath: resolvedPath, kind: 'TEXT' }),
			hunksApplied: hunks.length,
			oldLineCount,
			newLineCount,
			message: `成功应用 ${hunks.length} 个补丁块`,
		};
	});
}

/**
 * OpenClaw ApplyPatch 工具
 * 应用差异补丁到文件；标准差异与批量补丁统一由官方解析/应用核心处理。
 */
export const openclawApplyPatchTool: AnyAgentTool<ApplyPatchParams> = {
  name: 'openclawApplyPatch',
  description: `OpenClaw ApplyPatch：把一份完整补丁整体应用到目标文件。

## 何时使用
- 用户要求把已有 diff/patch 文件或补丁文本整体应用到指定文件
- 输入是 unified diff（\`--- a/path\`、\`+++ b/path\`、\`@@ -... +... @@\`）或批量补丁格式（\`*** Begin Patch\` / \`*** Update File: path\`）
- 不要把整份补丁拆成逐行编辑，也不要用 shell \`patch\` 或 \`git apply\` 绕过审阅

## 参数与能力
- \`filePath\` 指定目标文件绝对路径，\`patch\` 传完整补丁文本
- 支持预览模式（dry run）、反向应用（撤销）、自动备份与并发版本保护
- 写入前校验文件版本，写入后以原子发布更新目标`,
  parameters: applyPatchSchema,
  execute: async (params: ApplyPatchParams) => {
    const {
      filePath,
      patch,
      dryRun,
      reverse,
      backup,
      encoding,
      maxFileSize,
    } = params;
    const resolvedPath = resolvePath(filePath);
    const fileEncoding = encoding || 'utf-8';

    aiLogger.info(`Apply patch: file="${resolvedPath}", dryRun=${dryRun}`);

    try {
      const stats = await fs.stat(resolvedPath);
      if (!stats.isFile()) {
        return { success: false, error: '指定路径不是文件', filePath: resolvedPath };
      }
      if (stats.size > maxFileSize) {
        return {
          success: false,
          error: `文件过大 (${stats.size} 字节)，超过限制 (${maxFileSize} 字节)`,
          filePath: resolvedPath,
        };
      }

      const hunks = parseApplyPatchHunks(patch, reverse === true);
      if (hunks.length === 0) {
        return { success: false, error: '未找到有效的补丁块', filePath: resolvedPath };
      }

      if (!isUtf8Encoding(fileEncoding)) {
        return await applyLegacyEncodedPatch({
          resolvedPath,
          realPath: await fs.realpath(resolvedPath),
          hunks,
          dryRun: dryRun === true,
          backup: backup !== false,
          encoding: fileEncoding as BufferEncoding,
        });
      }

      const env = createFileOperationEnv();
      const target = await fileOperation({ op: 'resolve', path: resolvedPath, cwd: undefined }, env);
      const loaded = await fileOperation({
        op: 'load',
        path: target.real,
        display: resolvedPath,
        verb: 'patch',
        expected: undefined,
      }, env);
      const applied = applyDshPatchText(loaded.content, hunks);
      if (!applied.ok) {
        return { success: false, error: applied.error, filePath: resolvedPath };
      }
      const oldLineCount = loaded.content.split('\n').length;
      const newLineCount = applied.after.split('\n').length;
      if (dryRun) {
        return {
          success: true,
          dryRun: true,
          filePath: resolvedPath,
          hunksApplied: hunks.length,
          oldLineCount,
          newLineCount,
          preview: applied.after.split('\n').slice(0, 50).join('\n'),
          message: `将应用 ${hunks.length} 个补丁块`,
        };
      }
      if (backup !== false) {
        const backupPath = await createPatchBackup(resolvedPath, target.real);
        aiLogger.info(`Created backup: ${backupPath}`);
      }
      await fileOperation({
        op: 'store',
        path: target.real,
        display: resolvedPath,
        verb: 'patch',
        content: applied.after,
        crlf: loaded.crlf,
        version: loaded.version,
      }, env);

      aiLogger.info(
        `Applied patch to ${resolvedPath}: ${hunks.length} hunks, ${oldLineCount} -> ${newLineCount} lines`,
      );
      return {
        success: true,
        filePath: resolvedPath,
        file: toFileRefText({ absolutePath: resolvedPath, kind: 'TEXT' }),
        hunksApplied: hunks.length,
        oldLineCount,
        newLineCount,
        message: `成功应用 ${hunks.length} 个补丁块`,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Apply patch failed: ${errorMsg}`);
      return { success: false, error: errorMsg, filePath: resolvedPath };
    }
  },
};
