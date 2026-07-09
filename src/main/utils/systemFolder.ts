// 注意：确保在 Electron 环境中运行
import { app } from 'electron';
import {
  SystemPathDict,
  SystemPathKeys,
  SystemPathOption,
} from './nodeServer/types/computer/systemPaths';

/**
 * 获取系统常用目录路径
 * 支持平台：Windows、macOS、Linux
 */
export function getSystemPaths(): SystemPathOption[] {
  return Object.values(SystemPathKeys).map((item) => {
    const key = item as SystemPathKeys;
    return {
      label: SystemPathDict[key],
      value: key,
      path: app.getPath(key),
    };
  });
}
