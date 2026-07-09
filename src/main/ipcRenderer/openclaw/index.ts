/**
 * OpenClaw IPC 统一注册入口
 */
import { BrowserWindow } from 'electron';
import { initOpenClawGatewayIpc } from './gateway';
import { initOpenClawAgentsIpc } from './agents';
import { initOpenClawChannelsIpc } from './channels';
import { initOpenClawSessionsIpc } from './sessions';
import { initOpenClawSkillsIpc } from './skills';
import { initOpenClawProvidersIpc } from './providers';
import { initOpenClawSettingsIpc } from './settings';
import { initHostApiProxyIpc } from './hostApiProxy';
import { registerYuanXIpcHandlers } from './yuanx-compat';
import { initExecApprovalIpc } from './exec-approval';
import { initCliTerminalIpc } from './cli-terminal';
import { initOpenClawFilePreviewIpc } from './file-preview';

export function registerOpenClawIpc(mainWindow: BrowserWindow) {
  // yuan-platform 原有 IPC handlers (via Express server routes)
  initOpenClawGatewayIpc();
  initOpenClawAgentsIpc();
  initOpenClawChannelsIpc();
  initOpenClawSessionsIpc();
  initOpenClawSkillsIpc();
  initOpenClawProvidersIpc();
  initOpenClawSettingsIpc();
  initHostApiProxyIpc();
  initOpenClawFilePreviewIpc();

  // YuanX 兼容 IPC handlers (renderer api-client.ts 使用这些 channel)
  registerYuanXIpcHandlers(mainWindow);

  // Exec Approval 审批功能
  initExecApprovalIpc(mainWindow);

  // CLI 终端功能
  initCliTerminalIpc(mainWindow);
}
