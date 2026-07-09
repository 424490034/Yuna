import { getGatewayManager } from '../instance';
import {
  buildOpenClawControlUiUrl,
  type OpenClawControlUiView,
} from '../../../../openclaw/utils/openclaw-control-ui';
import { scheduleControlUiDeviceAutoApproval } from '../../../../openclaw/utils/control-ui-device-pairing';
import { OpenClawControlModel } from '../../../store/ai/openclawControl';
import type { LogicFuncProps } from '../../../router';

/** Control UI 请求参数 */
type ControlUiRequest = {
  /** 初始视图 */
  view?: OpenClawControlUiView;
};

/** 判断 Control UI 视图是否合法 */
function isOpenClawControlUiView(value: unknown): value is OpenClawControlUiView {
  return value === 'dreams';
}

/** 获取 OpenClaw Control UI 的完整 URL（含 Token 认证） */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, ControlUiRequest>) {
  const manager = getGatewayManager();
  const status = manager.getStatus();
  if (status.state !== 'running') {
    return { url: null };
  }

  const body = requestBody.body ?? {};
  const queryView = typeof requestBody.query.view === 'string' ? requestBody.query.view : undefined;
  const requestView = body.view ?? queryView;
  const view = isOpenClawControlUiView(requestView) ? requestView : undefined;
  const token = (await OpenClawControlModel.getSetting('gatewayToken')) || '';
  const url = buildOpenClawControlUiUrl(status.port, token, { view });

  scheduleControlUiDeviceAutoApproval(manager);

  return { url };
}
