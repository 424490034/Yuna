import { v4 as uuidV4 } from 'uuid';

export function getUUid() {
  return uuidV4() + `${+new Date()}`;
}
