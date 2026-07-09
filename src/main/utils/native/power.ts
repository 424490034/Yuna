import { getNative } from '../desktopWindow';

type NativePowerExports = {
  setPowerAwake?: (enable: boolean) => void;
  isPowerAwake?: () => boolean;
};

export function setPowerAwake(enable: boolean) {
  const web = getNative() as NativePowerExports;
  try {
    web.setPowerAwake?.(enable);
  } catch {
    // ignore
  }
}

export function isPowerAwake(): boolean {
  const web = getNative() as NativePowerExports;
  try {
    return web.isPowerAwake?.() ?? false;
  } catch {
    return false;
  }
}
