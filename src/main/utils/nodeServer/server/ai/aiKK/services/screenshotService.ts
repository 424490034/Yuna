import path from 'path';
import fs from 'fs';
import os from 'os';
import { getShotScreenImg } from '../../../../../routerWin/screenshot/win';
import type { ScreenshotResult } from '../../../../types/ai/aikkTypes';

/** 截图服务 - 单例模式，复用项目已有的可靠截图方法 */
export class ScreenshotService {
  /** 单例实例 */
  private static instance: ScreenshotService;

  /** 私有构造函数，禁止外部实例化 */
  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): ScreenshotService {
    if (!ScreenshotService.instance) {
      ScreenshotService.instance = new ScreenshotService();
    }
    return ScreenshotService.instance;
  }

  /** 截取屏幕，复用 getShotScreenImg（原生捕获 + desktopCapturer 双重保障） */
  async capture(reason: string = 'manual'): Promise<ScreenshotResult> {
    try {
      /** 调用项目已有的可靠截图方法 */
      const data = await getShotScreenImg();
      /** 检查截图数据是否存在 */
      if (!data || !data.img) {
        return { success: false, filepath: null, error: '截图数据为空' };
      }
      /** 从 base64 data URL 提取纯 base64 数据 */
      const base64Match = data.img.match(/^data:image\/(\w+);base64,(.+)$/);
      if (!base64Match) {
        return { success: false, filepath: null, error: '截图数据格式无效' };
      }
      const imageBuffer = Buffer.from(base64Match[2], 'base64');
      /** 生成时间戳 */
      const timestamp = Date.now();
      /** 构建文件名 */
      const filename = `kk-screenshot-${reason}-${timestamp}.png`;
      /** 构建临时目录路径 */
      const tempDir = path.join(os.tmpdir(), 'kk-screenshots');
      /** 确保目录存在 */
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }
      /** 构建完整文件路径 */
      const filepath = path.join(tempDir, filename);
      /** 写入文件 */
      fs.writeFileSync(filepath, imageBuffer);
      return { success: true, filepath, error: null };
    } catch (error) {
      /** 提取错误信息 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, filepath: null, error: errorMessage };
    }
  }
}
