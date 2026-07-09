/* eslint-disable no-console */
import { debugLogger } from '../../../../logger';
import { orderNow } from '../../../../xlOrder';
import { exec } from 'child_process';
import { getSoftwareInfo } from '../../getAppToolPath';

export function openTraeOrder(projectLocalPath: string) {
  const traeInfo = getSoftwareInfo('trae');

  if (traeInfo && traeInfo.exePath) {
    // 使用cmd /c确保start命令在cmd环境中执行，兼容PowerShell
    const command = `cmd /c "start "Trae" "${traeInfo.exePath}" "${projectLocalPath}""`;

    exec(command, (error, stdout, stderr) => {
      if (error) {
        debugLogger.error(`执行失败: ${error.message}`, error);
        return;
      }
      if (stderr) debugLogger.warn(`警告输出: ${stderr}`);
      debugLogger.log(`Trae启动成功: ${stdout || '无输出'}`);
    });
  } else {
    // 回退到原来的方式
    orderNow('trae .', projectLocalPath);
  }
}
