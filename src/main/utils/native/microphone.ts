import { getNative } from '../desktopWindow';

type MicStatus = {
  volume: number;
  isMute: boolean;
};

type NativeMicExports = {
  getMicStatus?: () => MicStatus;
  setMicVolume?: (opts: { volume?: number; isMute?: boolean }) => void;
};

export function getMicStatus(): MicStatus {
  const web = getNative() as NativeMicExports;
  try {
    return web.getMicStatus?.() ?? { volume: 0, isMute: true };
  } catch {
    return { volume: 0, isMute: true };
  }
}

export function setMicVolume(opts: { volume?: number; isMute?: boolean }) {
  const web = getNative() as NativeMicExports;
  try {
    web.setMicVolume?.(opts);
  } catch {
    // ignore
  }
}
