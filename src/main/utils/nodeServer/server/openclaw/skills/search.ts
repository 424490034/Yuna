import { getClawHubService } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 搜索技能（通过 ClawHub CLI 搜索 ClawHub 市场中的技能） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const clawHub = getClawHubService();
  try {
    const query = (requestBody.body as { query?: string })?.query || '';
    const results = await clawHub.search({ query });
    return { success: true, results };
  } catch (error) {
    return { success: false, error: String(error), results: [] };
  }
}
