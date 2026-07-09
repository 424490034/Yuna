import { ElectronControlModel } from '../../store/electron/control';
import { ElectronControlType } from '../../types/electron/control';

export type QuerySystemGlobalControlResponse = ElectronControlType;

export default async function () {
  return await ElectronControlModel.query();
}
