import { stopPowerShell } from '../../../powerShell';

export default async function () {
  try {
    await stopPowerShell();

    return 'success';
  } catch {
    return '关闭识别,请手动关闭';
  }
}
