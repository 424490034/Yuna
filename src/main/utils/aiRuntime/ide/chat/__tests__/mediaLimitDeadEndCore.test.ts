// info mediaLimitDeadEndCore 单测：英文/中文媒体上限证据、窄匹配防误判、cause 链穿透、提示文案
import {
  describeMediaLimitDeadEndMessage,
  isMediaLimitPayloadRejection,
} from '../mediaLimitDeadEndCore';

describe('isMediaLimitPayloadRejection', () => {
  it('英文媒体上限证据判定为媒体死路', () => {
    expect(isMediaLimitPayloadRejection('request_too_large: too many images')).toBe(true);
    expect(isMediaLimitPayloadRejection('image count exceeds the limit of 20')).toBe(true);
    expect(isMediaLimitPayloadRejection('limit of 20 images per request')).toBe(true);
    expect(isMediaLimitPayloadRejection('maximum of 5 images allowed')).toBe(true);
    expect(isMediaLimitPayloadRejection('number of images exceeds the maximum')).toBe(true);
    expect(isMediaLimitPayloadRejection('image is too large')).toBe(true);
    expect(isMediaLimitPayloadRejection('image dimensions exceed 8000 pixels')).toBe(true);
  });

  it('中文媒体上限证据判定为媒体死路', () => {
    expect(isMediaLimitPayloadRejection('图片数量超过上限')).toBe(true);
    expect(isMediaLimitPayloadRejection('最多只能上传 20 张图片')).toBe(true);
    expect(isMediaLimitPayloadRejection('图片尺寸过大，请压缩后重试')).toBe(true);
    expect(isMediaLimitPayloadRejection('图像过大')).toBe(true);
    expect(isMediaLimitPayloadRejection('图片过多')).toBe(true);
  });

  it('无关媒体文案不误判（vision 模型名 / media type / 普通溢出）', () => {
    expect(isMediaLimitPayloadRejection('model llava-vision not found')).toBe(false);
    expect(isMediaLimitPayloadRejection('unsupported media type application/json')).toBe(false);
    expect(isMediaLimitPayloadRejection('prompt is too long: 300000 tokens > 200000')).toBe(false);
    expect(isMediaLimitPayloadRejection('vision model requires image input')).toBe(false);
  });

  it('沿 cause 链逐层检查', () => {
    const nested = new Error('request failed', {
      cause: new Error('image count exceeds the limit of 20'),
    });
    expect(isMediaLimitPayloadRejection(nested)).toBe(true);
  });

  it('空与非错误形态返回 false', () => {
    expect(isMediaLimitPayloadRejection('')).toBe(false);
    expect(isMediaLimitPayloadRejection(null)).toBe(false);
    expect(isMediaLimitPayloadRejection(undefined)).toBe(false);
    expect(isMediaLimitPayloadRejection(42)).toBe(false);
  });
});

describe('describeMediaLimitDeadEndMessage', () => {
  it('携带模型标识与可操作出路', () => {
    const text = describeMediaLimitDeadEndMessage('gpt-4o');
    expect(text).toContain('gpt-4o');
    expect(text).toContain('压缩');
    expect(text).toContain('图片');
  });

  it('模型标识缺省时提示仍完整', () => {
    const text = describeMediaLimitDeadEndMessage();
    expect(text).toContain('当前模型');
  });
});
