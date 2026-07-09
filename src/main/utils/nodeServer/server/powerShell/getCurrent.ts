import { getCurrentPowerShell } from '../../../powerShell';

export default async function () {
  const data = await getCurrentPowerShell();

  return data;
}
