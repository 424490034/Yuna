import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import {
  endToolExec,
  isSpawnNotFoundError,
  runPandoc,
  startToolExec,
} from './utils';

/** pandocVersion 工具参数类型 */
type PandocVersionParams = Record<string, never>;

/** 参数定义 */
const parameters = z.object({});

/**
 * Pandoc 版本检查工具
 * 检查系统是否已安装 pandoc，并返回版本信息（用于环境自检与排障）
 */
export const pandocVersion: AnyAgentTool<PandocVersionParams> = {
  name: 'pandocVersion',
  description:
    '检查系统是否已安装 pandoc，并返回版本信息（用于环境自检与排障）。',
  parameters,
  execute: async () => {
    let finished = false;

    /** 安全结束工具执行 */
    const safeEnd = (
      status: 'success' | 'error' | 'cancelled',
      message?: string,
    ) => {
      if (finished) return;
      finished = true;
      endToolExec('pandocVersion', status, message);
    };

    try {
      startToolExec('pandocVersion', 'Pandoc 版本');
      const result = await runPandoc('pandocVersion', ['-v']);
      const text = `${result.stdout}\n${result.stderr}`.trim();
      const firstLine = result.stdout.split(/\r?\n/).find((line) => line.trim());

      safeEnd('success');
      return JSON.stringify(
        {
          installed: result.exitCode === 0,
          versionLine: firstLine ?? null,
          raw: text || null,
        },
        null,
        2,
      );
    } catch (error) {
      if (isSpawnNotFoundError(error)) {
        safeEnd('success');
        return JSON.stringify(
          {
            installed: false,
            versionLine: null,
            raw: null,
            hint: '未检测到 pandoc。可先确认是否需要安装，再打开安装指引页面。',
          },
          null,
          2,
        );
      }

      safeEnd('error', error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        return `检查 pandoc 失败: ${error.message}`;
      }
      return `检查 pandoc 失败: ${String(error)}`;
    }
  },
};
