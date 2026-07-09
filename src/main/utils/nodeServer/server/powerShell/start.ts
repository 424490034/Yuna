import { startPowerShell } from '../../../powerShell';

export default async function () {
  try {
    await startPowerShell();

    return 'success';
  } catch {
    return '启动失败,请先启动powershell软件';
  }
}
