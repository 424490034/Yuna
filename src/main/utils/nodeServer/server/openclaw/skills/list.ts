import { getClawHubService } from '../instance';

/** 获取已安装技能列表（通过 ClawHub CLI list 命令） */
export default async function () {
  const clawHub = getClawHubService();
  try {
    const results = await clawHub.listInstalled();
    return { success: true, results };
  } catch (error) {
    return { success: false, error: String(error), results: [] };
  }
}
