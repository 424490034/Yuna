import fs from 'node:fs';
import {
  ClipboardManager,
  ClipboardItem,
} from '../../../clipboard/ClipboardManager';
import {
  writeClipboardFiles,
  writeClipboardImage,
  writeClipboardText,
} from '../../../native/clipboard';
import { LogicFuncProps } from '../../router';
import { ClipboardType } from '../../store/clipboard';

type ReplayClipboardRequest = {
  id: string;
};

export type ReplayClipboardResponse = {
  success: boolean;
  type: ClipboardType;
  validTotal: number;
  invalidTotal: number;
};

const MAX_CLIPBOARD_IMAGE_BYTES = 20 * 1024 * 1024;
const IMAGE_DATA_URL_PATTERN = /^data:image\/([a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;

const parseFilePaths = (content: string): string[] => {
  try {
    const value: unknown = JSON.parse(content);
    if (!Array.isArray(value)) {
      return [];
    }

    return value.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
};

const replayText = (item: ClipboardItem): ReplayClipboardResponse => {
  if (!item.content.trim()) {
    throw new Error('剪贴板文本为空，无法回放');
  }

  const success = writeClipboardText(item.content);
  if (!success) {
    throw new Error('文本回放失败');
  }

  return {
    success: true,
    type: 'text',
    validTotal: 1,
    invalidTotal: 0,
  };
};

const replayImage = (item: ClipboardItem): ReplayClipboardResponse => {
  const match = item.content.match(IMAGE_DATA_URL_PATTERN);
  if (!match) {
    throw new Error('图片记录已失效，无法回放');
  }

  const base64Data = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
  if (estimatedBytes > MAX_CLIPBOARD_IMAGE_BYTES) {
    throw new Error('图片记录过大，无法回放');
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (!buffer.length || buffer.length > MAX_CLIPBOARD_IMAGE_BYTES) {
    throw new Error('图片记录已损坏，无法回放');
  }

  const success = writeClipboardImage(buffer);
  if (!success) {
    throw new Error('图片回放失败');
  }

  return {
    success: true,
    type: 'image',
    validTotal: 1,
    invalidTotal: 0,
  };
};

const replayFiles = (item: ClipboardItem): ReplayClipboardResponse => {
  const files = parseFilePaths(item.content);
  const validFiles = files.filter((filePath) => fs.existsSync(filePath));

  if (!validFiles.length) {
    throw new Error('文件已全部失效，无法回放');
  }

  const success = writeClipboardFiles(validFiles);
  if (!success) {
    throw new Error('文件回放失败');
  }

  return {
    success: true,
    type: 'file',
    validTotal: validFiles.length,
    invalidTotal: files.length - validFiles.length,
  };
};

export default async function replayClipboard(
  requestData: LogicFuncProps<ReplayClipboardRequest, ReplayClipboardResponse>,
) {
  const { id } = requestData.requestBody.body;
  if (!id) {
    throw new Error('无效的剪贴板记录ID');
  }

  const history = await ClipboardManager.getInstance().getHistory();
  const item = history.find((record) => record.id === id);

  if (!item) {
    throw new Error('剪贴板记录不存在');
  }

  if (item.status === 'missing') {
    throw new Error('剪贴板记录已失效，无法回放');
  }

  if (item.status === 'corrupt') {
    throw new Error('剪贴板记录已损坏，无法回放');
  }

  if (item.type === 'text') {
    return replayText(item);
  }

  if (item.type === 'image') {
    return replayImage(item);
  }

  return replayFiles(item);
}
