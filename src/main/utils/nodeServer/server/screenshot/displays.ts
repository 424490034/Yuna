import { LogicFuncProps } from '../../router';
import { screen, Display } from 'electron';

export type ScreenshotDisplaysRequest = void;
export type ScreenshotDisplaysResponse = Display[];

type ScreenshotDisplaysProps = LogicFuncProps<
  ScreenshotDisplaysResponse,
  ScreenshotDisplaysRequest
>;

export default async function (_props: ScreenshotDisplaysProps) {
  return screen.getAllDisplays();
}