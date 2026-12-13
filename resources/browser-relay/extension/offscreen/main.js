// info 离屏 GIF 编码入口：在离屏文档中用画布合成帧并调用 gifenc 编码
// info 接收服务工作线程发来的帧消息，回传 GIF 字节的 base64 或错误
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { canvasSize, frameLayout } from './layout.js';
import { ENCODE_GIF, GIF_MIME } from './messages.js';

/**
 * 解码帧像素
 * @param {object} frame 帧
 * @returns {Uint8ClampedArray} RGBA 像素
 */
function decodePixels(frame) {
  const data = frame ? frame.data : null;
  if (data instanceof Uint8ClampedArray) {
    return data;
  }
  if (data instanceof Uint8Array) {
    return new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8ClampedArray(data);
  }
  if (typeof data === 'string') {
    const encoded = data.indexOf(',') >= 0 ? data.slice(data.indexOf(',') + 1) : data;
    const binary = atob(encoded);
    const bytes = new Uint8ClampedArray(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  if (Array.isArray(data)) {
    const bytes = new Uint8ClampedArray(data.length);
    for (let index = 0; index < data.length; index += 1) {
      bytes[index] = Number(data[index]) || 0;
    }
    return bytes;
  }
  throw new Error('GIF 帧缺少像素数据');
}

/**
 * 把字节转成 base64
 * @param {Uint8Array} bytes 字节
 * @returns {string} base64
 */
function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/**
 * 把一帧画进源画布
 * @param {CanvasRenderingContext2D} context 源画布上下文
 * @param {object} frame 帧
 * @param {Uint8ClampedArray} pixels 像素
 * @returns {void}
 */
function paintFrame(context, frame, pixels) {
  const width = frame.width;
  const height = frame.height;
  const expected = width * height * 4;
  if (pixels.length < expected) {
    throw new Error('GIF 帧像素数量与尺寸不符');
  }
  context.putImageData(new ImageData(pixels.slice(0, expected), width, height), 0, 0);
}

/**
 * 编码帧序列为 GIF
 * @param {Array<object>} frames 帧序列
 * @returns {{base64: string, mime: string, byteLength: number}} 编码结果
 */
function encodeFrames(frames) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('没有可导出的截图帧');
  }
  const canvas = canvasSize(frames);
  const output = document.createElement('canvas');
  output.width = canvas.width;
  output.height = canvas.height;
  const outputContext = output.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!outputContext) {
    throw new Error('浏览器无法创建 GIF 画布');
  }
  const source = document.createElement('canvas');
  const sourceContext = source.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!sourceContext) {
    throw new Error('浏览器无法创建 GIF 帧画布');
  }
  const encoder = GIFEncoder();
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    const layout = frameLayout(canvas, frame, index, frames.length);
    source.width = frame.width;
    source.height = frame.height;
    paintFrame(sourceContext, frame, decodePixels(frame));
    outputContext.fillStyle = '#09090a';
    outputContext.fillRect(0, 0, canvas.width, canvas.height);
    outputContext.drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = outputContext.getImageData(0, 0, canvas.width, canvas.height);
    const palette = quantize(image.data, 256);
    const pixels = applyPalette(image.data, palette);
    encoder.writeFrame(pixels, canvas.width, canvas.height, {
      palette: palette,
      delay: layout.delay,
      repeat: 0,
    });
  }
  encoder.finish();
  const bytes = encoder.bytesView();
  return { base64: bytesToBase64(bytes), mime: GIF_MIME, byteLength: bytes.byteLength };
}

/**
 * 处理编码请求
 * @param {object} message 消息
 * @returns {boolean} 是否接管消息
 */
function handleMessage(message) {
  if (!message || message.yuna !== ENCODE_GIF) {
    return false;
  }
  return true;
}

// info 监听服务工作线程的编码请求，异步回执需要返回 true 保持通道
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!handleMessage(message)) {
    return false;
  }
  try {
    const result = encodeFrames(message.frames);
    sendResponse({ ok: true, base64: result.base64, mime: result.mime, byteLength: result.byteLength });
  } catch (error) {
    sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
  return false;
});
