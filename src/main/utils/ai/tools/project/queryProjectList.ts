import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { BasicsProject } from '../../../nodeServer/store/project/basicsProject';

/** queryProjectList 工具参数类型 */
type QueryProjectListParams = {
  /** 页码，默认为 1 */
  page?: number;
  /** 每页数量，默认为 20 */
  pageSize?: number;
  /** 按项目名称过滤 */
  name?: string;
};

/** 工具参数定义 */
const parameters = z.object({
  page: z.number().describe('页码，默认为 1').optional(),
  pageSize: z.number().describe('每页数量，默认为 20').optional(),
  name: z.string().describe('按项目名称过滤').optional(),
});

/**
 * 查询项目列表工具
 * 支持分页和按名称过滤
 */
export const queryProjectList: AnyAgentTool<QueryProjectListParams> = {
  name: 'queryProjectList',
  description: '查询项目列表。',
  parameters,
  execute: async (params) => {
    const { page = 1, pageSize = 20, name } = params;

    try {
      const data = await BasicsProject.query({
        page,
        pageSize,
        name,
      });
      return data;
    } catch (error) {
      if (error instanceof Error) {
        return `Error querying project list: ${error.message}`;
      }
      return `Error querying project list: ${String(error)}`;
    }
  },
};
