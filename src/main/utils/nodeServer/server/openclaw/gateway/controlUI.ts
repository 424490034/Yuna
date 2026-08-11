import { getGatewayManager } from '../instance';
import {
  buildOpenClawControlUiUrl,
} from '../../../../openclaw/utils/openclaw-control-ui';
import { scheduleControlUiDeviceAutoApproval } from '../../../../openclaw/utils/control-ui-device-pairing';
import { OpenClawControlModel } from '../../../store/ai/openclawControl';

/** 获取 OpenClaw Control UI 的完整 URL（含 Token 认证） */
export default async function (): Promise<{ url: string | null }> {
  const manager = getGatewayManager();
  const status = manager.getStatus();
  if (status.state !== 'running') {
    return { url: null };
  }

  const token = (await OpenClawControlModel.getSetting('gatewayToken')) || '';
  const url = buildOpenClawControlUiUrl(status.port, token);

  scheduleControlUiDeviceAutoApproval(manager);

  return { url };
}
