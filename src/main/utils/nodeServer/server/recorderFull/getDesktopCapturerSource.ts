import { desktopCapturer, screen } from 'electron';

export type RecorderFullGetDesktopCapturerSourceResponse = {
  id: string;
  name: string;
  display_id?: string;
};

export default async function (): Promise<RecorderFullGetDesktopCapturerSourceResponse | null> {
  try {
    // 获取鼠标当前所在位置对应的显示器
    const cursorPoint = screen.getCursorScreenPoint();
    const currentDisplay = screen.getDisplayNearestPoint(cursorPoint);
    const targetDisplayId = currentDisplay.id;

    const sources = await desktopCapturer.getSources({ types: ['screen'] });

    // 匹配鼠标所在显示器的 source（display_id 与 screen id 对应）
    const source =
      sources.find((s) => parseInt(s.display_id, 10) === targetDisplayId) ||
      sources[0];

    if (!source) {
      return null;
    }

    return {
      id: source.id,
      name: source.name,
      display_id: source.display_id,
    };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('获取桌面捕获源失败:', error);
    return null;
  }
}
