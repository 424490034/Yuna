import os from 'os';
import { orderNow } from '../../../../xlOrder';

export function openPowerShellOrder(projectLocalPath?: string, order?: string) {
  orderNow(order ? `start powershell -NoExit -Command ${order}` : 'start powershell', projectLocalPath || os.homedir());
}
