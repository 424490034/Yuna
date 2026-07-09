import { orderNow } from '../../../../xlOrder';

export function openCursorOrder(projectLocalPath: string) {
  orderNow('cursor .', projectLocalPath);
}
