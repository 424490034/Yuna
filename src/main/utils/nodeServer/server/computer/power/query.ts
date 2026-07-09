import { isPowerAwake } from '../../../../native/power';

export default async () => {
  const status = isPowerAwake();
  return status;
};
