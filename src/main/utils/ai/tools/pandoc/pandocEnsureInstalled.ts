import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { requestConfirmation } from '../../utils/interaction';
import { openInBrowser } from '../../../windowOrder';
import {
  endToolExec,
  isSpawnNotFoundError,
  runPandoc,
  startToolExec,
} from './utils';

/** pandocEnsureInstalled 工具参数类型 */
type PandocEnsureInstalledParams = Record<string, never>;

/** 参数定义 */
const parameters = z.object({});

/**
 * 检查 pandoc 是否已安装工具
 * 若未安装则询问用户是否打开安装指引页面
 */
export const pandocEnsureInstalled: AnyAgentTool<PandocEnsureInstalledParams> = {
  name: 'pandocEnsureInstalled',
  description:
    '检查 pandoc 是否已安装；若未安装则询问用户是否打开安装指引页面。',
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
      endToolExec('pandocEnsureInstalled', status, message);
    };

    try {
      startToolExec('pandocEnsureInstalled', '检查 Pandoc');
      const result = await runPandoc('pandocEnsureInstalled', ['-v']);
      const firstLine = result.stdout
        .split(/\r?\n/)
        .find((line) => line.trim());

      if (result.exitCode !== 0) {
        safeEnd(
          'error',
          result.stderr.trim() || `pandoc 退出码: ${String(result.exitCode)}`,
        );
        return JSON.stringify(
          {
            installed: false,
            versionLine: firstLine ?? null,
            message:
              '检测到 pandoc 命令不可用或异常退出。可尝试重新安装或检查 PATH。',
          },
          null,
          2,
        );
      }

      safeEnd('success');
      return JSON.stringify(
        {
          installed: true,
          versionLine: firstLine ?? null,
        },
        null,
        2,
      );
    } catch (error) {
      if (!isSpawnNotFoundError(error)) {
        safeEnd(
          'error',
          error instanceof Error ? error.message : String(error),
        );
        if (error instanceof Error) {
          return `检查 pandoc 失败: ${error.message}`;
        }
        return `检查 pandoc 失败: ${String(error)}`;
      }

      const confirmed = await requestConfirmation('是否需要安装 Pandoc？', {
        operation: '安装 Pandoc',
        details:
          '系统未检测到 pandoc 命令。确认后将打开 Pandoc 官方安装指引页面；安装完成后请重新发起对话再继续转换。',
      });

      if (!confirmed) {
        safeEnd('cancelled', '用户拒绝安装指引');
        return '未检测到 pandoc，且用户拒绝打开安装指引页面。';
      }

      await openInBrowser('https://pandoc.org/installing.html');
      safeEnd('cancelled', '已打开安装指引页面');
      return '已在浏览器中打开 Pandoc 安装指引页面：https://pandoc.org/installing.html\n请安装完成后重新发起对话再继续。';
    }
  },
};
