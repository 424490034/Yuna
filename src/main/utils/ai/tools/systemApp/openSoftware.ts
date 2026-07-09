import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { openDesktopLnk } from '../../../desktopLnk';
import { DesktopTrayLnk } from '../../../nodeServer/store/desktopLnk/trayLnk';
import { LnkFiles } from '../../../nodeServer/types/desktopLnk';

/** 打开软件工具的参数类型 */
type OpenSoftwareParams = z.infer<typeof openSoftwareParameters>;

/** 打开软件工具的参数定义 */
const openSoftwareParameters = z.object({
  softwareName: z.string().describe('要打开的软件名称，例如 "Chrome", "WeChat" 等。'),
  exactMatch: z.boolean().describe('是否要求软件名称精确匹配。默认为 false，即支持模糊匹配。').optional(),
});

/** 打开软件工具 */
export const openSoftware: AnyAgentTool<OpenSoftwareParams> = {
  name: 'openSoftware',
  description:
    '打开系统中已安装的软件（基于桌面快捷方式）。会自动查找软件的安装路径并启动它。如果存在多个同名软件，可能需要提供更精确的名称。',
  parameters: openSoftwareParameters,
  execute: async (params: OpenSoftwareParams) => {
    const { softwareName, exactMatch = false } = params;
    try {
      const allLnkFiles: LnkFiles[] = (await DesktopTrayLnk.queryAll()) || [];
      const searchNameLower = softwareName.toLowerCase();

      let matchedLnk: LnkFiles | undefined;

      if (exactMatch) {
        matchedLnk = allLnkFiles.find(
          (item) => (item.name || '').toLowerCase() === searchNameLower,
        );
      } else {
        // 优先尝试精确匹配
        matchedLnk = allLnkFiles.find(
          (item) => (item.name || '').toLowerCase() === searchNameLower,
        );

        // 如果没有精确匹配，尝试模糊匹配
        if (!matchedLnk) {
          matchedLnk = allLnkFiles.find((item) =>
            (item.name || '').toLowerCase().includes(searchNameLower),
          );
        }
      }

      if (!matchedLnk) {
        return `未找到软件 "${softwareName}" 的快捷方式。请尝试使用 "getSystemSoftware" 工具搜索正确的软件名称。`;
      }

      // 使用 openDesktopLnk 打开 .lnk 文件
      openDesktopLnk(matchedLnk.lnkPath);

      return `成功打开软件: ${matchedLnk.name}`;
    } catch (error) {
      if (error instanceof Error) {
        return `打开软件出错: ${error.message}`;
      }
      return `打开软件出错: ${String(error)}`;
    }
  },
};
