/**
 * OpenClaw Gateway Manager Singleton
 * Provides a shared GatewayManager instance for all handlers
 */
import { GatewayManager } from '../../../openclaw/gateway/manager';
import { ClawHubService } from '../../../openclaw/gateway/clawhub';
import { AcpChatService } from '../../../openclaw/services/acp/acp-chat-service';
import { AcpSessionAccessRegistry } from '../../../openclaw/services/acp/acp-session-access-registry';
import { attachmentOpenWithService } from '../../../openclaw/services/attachment-open-with';
import {
  StagedAttachmentRegistry,
  createAttachmentAccess,
  type AttachmentAccess,
} from '../../../openclaw/services/attachment-access';

let managerInstance: GatewayManager | null = null;
let clawHubInstance: ClawHubService | null = null;
let acpChatServiceInstance: AcpChatService | null = null;
let accessRegistryInstance: AcpSessionAccessRegistry | null = null;
let stagedAttachmentRegistryInstance: StagedAttachmentRegistry | null = null;
let attachmentAccessInstance: AttachmentAccess | null = null;

/** 获取全局 GatewayManager 单例 */
export function getGatewayManager(): GatewayManager {
  if (!managerInstance) {
    managerInstance = new GatewayManager();
  }
  return managerInstance;
}

/** 获取全局 ClawHubService 单例 */
export function getClawHubService(): ClawHubService {
  if (!clawHubInstance) {
    clawHubInstance = new ClawHubService();
  }
  return clawHubInstance;
}

/** 获取全局 AcpSessionAccessRegistry 单例 */
export function getAcpSessionAccessRegistry(): AcpSessionAccessRegistry {
  if (!accessRegistryInstance) {
    accessRegistryInstance = new AcpSessionAccessRegistry();
  }
  return accessRegistryInstance;
}

/** 获取全局 StagedAttachmentRegistry 单例 */
export function getStagedAttachmentRegistry(): StagedAttachmentRegistry {
  if (!stagedAttachmentRegistryInstance) {
    stagedAttachmentRegistryInstance = new StagedAttachmentRegistry();
  }
  return stagedAttachmentRegistryInstance;
}

/** 获取全局 AttachmentAccess 单例 */
export function getAttachmentAccess(): AttachmentAccess {
  if (!attachmentAccessInstance) {
    attachmentAccessInstance = createAttachmentAccess({
      sessionAccessRegistry: getAcpSessionAccessRegistry(),
      stagedAttachments: getStagedAttachmentRegistry(),
      openWith: attachmentOpenWithService,
    });
  }
  return attachmentAccessInstance;
}

/** 安全执行 Gateway RPC 调用，统一错误处理格式 */
export async function safeRpc<T>(
  method: string,
  params?: unknown,
  timeoutMs?: number,
): Promise<T> {
  const manager = getGatewayManager();
  if (!manager.isConnected()) {
    throw new Error('Gateway 未连接');
  }
  return manager.rpc<T>(method, params, timeoutMs);
}

/** 获取全局 AcpChatService 单例 */
export function getAcpChatService(): AcpChatService {
  if (!acpChatServiceInstance) {
    acpChatServiceInstance = new AcpChatService(
      undefined as unknown as {
        webContents: Pick<Electron.BrowserWindow['webContents'], 'send'>;
      },
      getAcpSessionAccessRegistry(),
    );
  }
  return acpChatServiceInstance;
}

/** 设置 AcpChatService 的 mainWindow 引用（nodeServer 初始化时调用） */
export function setAcpChatServiceMainWindow(mainWindow: {
  webContents: Pick<Electron.BrowserWindow['webContents'], 'send'>;
}): void {
  if (acpChatServiceInstance) {
    acpChatServiceInstance.setMainWindow(mainWindow);
  }
}

/** 初始化 AcpChatService 与 nodeServer 生命周期绑定 */
export function initAcpChatService(acpService: AcpChatService): void {
  acpChatServiceInstance = acpService;
  // 注册 nodeServer 关闭 hook
  process.on('beforeExit', () => acpService.dispose());
}
