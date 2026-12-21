/**
 * @jest-environment node
 */
// info 截图复制到剪贴板 handler 测试：DataURL → 原生图片 → 系统剪贴板；
// info 主进程原生写入绕开 Chromium clipboard-sanitized-write 权限门（渲染层 navigator.clipboard.write 被拒）
jest.mock('electron', () => ({
  nativeImage: {
    createFromDataURL: jest.fn(),
  },
}));
jest.mock('../../../../native/clipboard', () => ({
  writeClipboardImage: jest.fn(() => true),
}));

import { nativeImage } from 'electron';
import { writeClipboardImage } from '../../../../native/clipboard';
import screenshotCopy, { type ScreenshotCopyRequest } from '../copy';

// info 构造 LogicFuncProps 最小入参（框架仅消费 requestBody.body）
const makeProps = (fileData: string) =>
  ({
    requestBody: { body: { fileData } satisfies ScreenshotCopyRequest },
  }) as unknown as Parameters<typeof screenshotCopy>[0];

// info nativeImage 替身（按 isEmpty 判定解码有效性）
const mockNativeImage = (isEmpty: boolean): void => {
  (nativeImage.createFromDataURL as jest.Mock).mockReturnValue({ isEmpty: () => isEmpty });
};

describe('screenshot copy handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('DataURL 解码为原生图片并写入系统剪贴板', async () => {
    const image = { isEmpty: () => false, toPNG: () => Buffer.from([1, 2, 3]) };
    (nativeImage.createFromDataURL as jest.Mock).mockReturnValue(image);
    const res = await screenshotCopy(makeProps('data:image/png;base64,AAAA'));
    expect(nativeImage.createFromDataURL).toHaveBeenCalledWith('data:image/png;base64,AAAA');
    expect(writeClipboardImage).toHaveBeenCalledWith(image.toPNG());
    expect(res).toEqual({ status: 'success' });
  });

  it('解码结果为空图（非法数据）→ 抛错且不写剪贴板', async () => {
    mockNativeImage(true);
    await expect(screenshotCopy(makeProps('data:image/png;base64,INVALID'))).rejects.toThrow(
      'invalid image data',
    );
    expect(writeClipboardImage).not.toHaveBeenCalled();
  });
});
