import { getClawHubService } from '../instance';
import { ClawhubGateError } from '../../../../openclaw/gateway/clawhubScriptGate';
import type { LogicFuncProps } from '../../../router';

/** 安装技能（通过 ClawHub CLI install 命令） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const clawHub = getClawHubService();
  try {
    const body = requestBody.body as { slug?: string; version?: string; force?: boolean; approveScripts?: boolean };
    const { slug, version, force, approveScripts } = body;
    if (!slug) {
      return { success: false, error: '缺少 slug 参数' };
    }
    await clawHub.install({ slug, version, force, approveScripts: approveScripts === true });
    return { success: true };
  } catch (error) {
    // info 门禁失败时回传原因码（如 unsupported），便于调用方区分预检不支持
    if (error instanceof ClawhubGateError) {
      return { success: false, error: error.message, reason: error.reason };
    }
    return { success: false, error: String(error) };
  }
}
