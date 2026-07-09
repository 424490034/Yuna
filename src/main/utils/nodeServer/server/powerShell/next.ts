import { nextPowerShell } from '../../../powerShell';

export default async function () {
  await nextPowerShell();

  return 'success';
}
