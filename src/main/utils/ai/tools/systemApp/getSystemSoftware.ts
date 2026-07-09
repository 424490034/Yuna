import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { DesktopTrayLnk } from '../../../nodeServer/store/desktopLnk/trayLnk';
import { LnkFiles } from '../../../nodeServer/types/desktopLnk';

/** 获取系统软件工具的参数类型 */
type GetSystemSoftwareParams = z.infer<typeof getSystemSoftwareParameters>;

/** 获取系统软件工具的参数定义 */
const getSystemSoftwareParameters = z.object({
  keyword: z.string().describe('搜索关键词。如果提供，将进行模糊搜索；如果不提供，将列出系统中已安装的软件列表。').optional(),
  maxResults: z.number().describe('返回的最大结果数量，默认为 50。').optional(),
});

/** 获取系统软件工具 */
export const getSystemSoftware: AnyAgentTool<GetSystemSoftwareParams> = {
  name: 'getSystemSoftware',
  description:
    '搜索或列出系统中已安装的软件（基于桌面快捷方式）。仅在以下场景使用：1) 用户明确询问"系统安装了什么软件"或"列出软件列表"；2) 用户询问某款软件是否安装或其安装路径；3) 用户需要打开某款软件但不确定确切名称，需要先搜索。注意：普通问答、代码编写、知识问答等场景不要调用此工具。',
  parameters: getSystemSoftwareParameters,
  execute: async (params: GetSystemSoftwareParams) => {
    const { keyword, maxResults = 50 } = params;
    try {
      const allLnkFiles: LnkFiles[] = (await DesktopTrayLnk.queryAll()) || [];

      if (!keyword) {
        return JSON.stringify(allLnkFiles.slice(0, maxResults), null, 2);
      }

      const keywordLower = keyword.toLowerCase();
      const results = allLnkFiles.filter((item) =>
        (item.name || '').toLowerCase().includes(keywordLower),
      );

      if (results.length === 0) {
        return `未找到包含 "${keyword}" 的软件。`;
      }

      return JSON.stringify(results.slice(0, maxResults), null, 2);
    } catch (error) {
      if (error instanceof Error) {
        return `获取软件列表失败: ${error.message}`;
      }
      return `获取软件列表失败: ${String(error)}`;
    }
  },
};
