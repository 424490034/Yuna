import { getNative } from '../desktopWindow';

type NativeMonitorExports = {
  setMonitorState?: (turnOff: boolean) => void;
  getMonitorState?: () => boolean;
};

export function setMonitorState(turnOff: boolean) {
  const web = getNative() as NativeMonitorExports;
  try {
    web.setMonitorState?.(turnOff);
  } catch {
    // ignore
  }
}

export function getMonitorState(): boolean {
  const web = getNative() as NativeMonitorExports;
  try {
    return web.getMonitorState?.() ?? false;
  } catch {
    return false;
  }
}
