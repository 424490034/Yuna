import { getClawHubService } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 安装技能（通过 ClawHub CLI install 命令） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const clawHub = getClawHubService();
  try {
    const body = requestBody.body as { slug?: string; version?: string; force?: boolean };
    const { slug, version, force } = body;
    if (!slug) {
      return { success: false, error: '缺少 slug 参数' };
    }
    await clawHub.install({ slug, version, force });
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
