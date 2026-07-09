import os from 'os';
import { orderNow } from '../../../../xlOrder';

export function openCmdOrder(projectLocalPath?: string, order?: string) {
  orderNow(order ? `start cmd /k ${order}` : 'start cmd /k', projectLocalPath || os.homedir());
}

export function openProjectOrder(projectLocalPath: string, order: string) {
  orderNow(`start cmd /k ${order}`, projectLocalPath);
}
