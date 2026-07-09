import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { DesktopVideoPlayControlType } from '../../../types/desktopWallpaper/desktopVideoPlayControl';

export type DesktopPlayControlQueryResponse = DesktopVideoPlayControlType;

export default async function (): Promise<DesktopPlayControlQueryResponse> {
  const control = await DesktopVideoPlayControl.query();

  return control;
}
