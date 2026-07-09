import { LogicFuncProps } from '../../router';
import {
  hideShotScreenWin,
  closeShotScreenWin,
} from '../../../routerWin/screenshot/win';

export type ScreenshotCancelRequest = void;
export type ScreenshotCancelResponse = 'success';

type ScreenshotCancelProps = LogicFuncProps<
  ScreenshotCancelResponse,
  ScreenshotCancelRequest
>;

export default async function (_props: ScreenshotCancelProps) {
  hideShotScreenWin();
  closeShotScreenWin();
  return 'success';
}
