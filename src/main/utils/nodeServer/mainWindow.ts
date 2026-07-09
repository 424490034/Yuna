import { BrowserWindow } from 'electron';
import { Express } from 'express';
import { ConfigService } from './server/ai/aiKK/services/configService';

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

  getAiHelperWorkspaceDir() {
    return ConfigService.getInstance().getConfig().workspaceDir;
  }
}

export default new WindowClass();
