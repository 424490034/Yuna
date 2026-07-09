import { ImageAndVideoKeys } from '../consts/tabs';
import { OperatingFloorPage } from './OperatingFloor';
import { PreviewPage } from './PreviewPage';

export const ImageAndVideoTabPages = {
  [ImageAndVideoKeys.Preview]: PreviewPage,
  [ImageAndVideoKeys.OperatingFloor]: OperatingFloorPage,
};
