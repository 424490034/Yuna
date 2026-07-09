import { getClawHubService } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 卸载技能（删除技能目录和清理 lock.json） */
async function uninstallSkill({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const clawHub = getClawHubService();
  try {
    const { slug } = requestBody.body as { slug?: string };
    if (!slug) {
      return { success: false, error: '缺少 slug 参数' };
    }
    await clawHub.uninstall({ slug });
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export default uninstallSkill;
