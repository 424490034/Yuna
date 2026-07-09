import { powerSaveBlocker } from 'electron';
import { aria2Logger } from '../../logger';

/** 电源节能阻止器ID */
let psbId: number | undefined;

/**
 * 电源管理器
 * 负责管理系统电源状态，防止系统在下载过程中进入休眠或挂起状态
 * 确保下载任务能够持续进行而不被系统节能功能中断
 */
export default class EnergyManager {
  /**
   * 启动电源节能阻止器
   * 防止应用程序被系统挂起，确保下载任务持续运行
   */
  startPowerSaveBlocker() {
    aria2Logger.info('[Yuan-Aria2] EnergyManager.startPowerSaveBlocker', psbId);
    // 如果阻止器已经启动，则跳过
    if (psbId && powerSaveBlocker.isStarted(psbId)) {
      return;
    }

    // 启动电源节能阻止器，防止应用挂起
    psbId = powerSaveBlocker.start('prevent-app-suspension');
    aria2Logger.info('[Yuan-Aria2] start power save blocker:', psbId);
  }

  /**
   * 停止电源节能阻止器
   * 允许系统恢复正常的节能行为
   */
  stopPowerSaveBlocker() {
    aria2Logger.info('[Yuan-Aria2] EnergyManager.stopPowerSaveBlocker', psbId);
    // 如果阻止器未启动或已停止，则跳过
    if (typeof psbId === 'undefined' || !powerSaveBlocker.isStarted(psbId)) {
      return;
    }

    // 停止电源节能阻止器
    powerSaveBlocker.stop(psbId);
    aria2Logger.info('[Yuan-Aria2] stop power save blocker:', psbId);
    psbId = undefined;
  }
}
