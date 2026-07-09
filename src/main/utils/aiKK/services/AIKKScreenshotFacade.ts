import { ScreenshotService } from '../../nodeServer/server/ai/aiKK/services/screenshotService';
import type { ScreenshotResult } from '../../nodeServer/types/ai/aikkTypes';

export class AIKKScreenshotFacade {
  /** 单例实例 */
  private static instance: AIKKScreenshotFacade;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKScreenshotFacade {
    if (!AIKKScreenshotFacade.instance) {
      AIKKScreenshotFacade.instance = new AIKKScreenshotFacade();
    }
    return AIKKScreenshotFacade.instance;
  }

  /** 执行截图 */
  async capture(reason = 'manual'): Promise<ScreenshotResult> {
    return ScreenshotService.getInstance().capture(reason);
  }

  /** 获取截图能力状态 */
  getStatus(): { available: boolean; error: string | null } {
    return { available: true, error: null };
  }
}
