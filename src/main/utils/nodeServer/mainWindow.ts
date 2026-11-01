import { BrowserWindow } from 'electron';
import { homedir } from 'node:os';
import { Express } from 'express';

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
   * 兜底用户主目录，避免命令以打包资源目录为 cwd 导致"目录跑偏"
   */
  async resolveAiHelperWorkspaceDir(): Promise<string> {
    return homedir();
  }
}

export default new WindowClass();
