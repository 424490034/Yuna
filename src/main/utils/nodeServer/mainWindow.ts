import { BrowserWindow } from 'electron';
import { homedir } from 'node:os';
import { Express } from 'express';
import { ConfigService } from './server/ai/aiKK/services/configService';
import { resolveAiKKWorkspaceDir } from './server/ai/aiKK/services/workspaceResolver';
import { aiLogger } from '../logger';

class WindowClass {
  mainWindow: BrowserWindow | null = null;
  app: Express | null = null;

  setMainWindow(window: BrowserWindow) {
    this.mainWindow = window;
  }

  setExpressApp(app: Express) {
    this.app = app;
  }

  getMainWindow() {
    return this.mainWindow;
  }

  /**
   * 解析 AI 助手工作目录（异步）
   * 语义与 aiKK 部署链路对齐：优先绑定 Agent / main Agent 的 OpenClaw 工作区，
   * 未配置时回退 OpenClaw 默认工作区；解析失败兜底用户主目录，
   * 避免 executeCommand 以打包资源目录（kkSkills）为 cwd 导致"目录跑偏"
   */
  async resolveAiHelperWorkspaceDir(): Promise<string> {
    try {
      const config = ConfigService.getInstance().getConfig();
      const dir = await resolveAiKKWorkspaceDir(config);
      return dir || homedir();
    } catch (err) {
      aiLogger.warn(
        `[mainWindow] AI 助手工作区解析失败，兜底用户主目录: ${err instanceof Error ? err.message : String(err)}`,
      );
      return homedir();
    }
  }
}

export default new WindowClass();
