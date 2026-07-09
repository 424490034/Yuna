import { writeClipboardImage } from '../../../native/clipboard';
import { LogicFuncProps } from '../../router';

type WriteImageRequest = {
  image: string;
};

const MAX_CLIPBOARD_IMAGE_BYTES = 20 * 1024 * 1024;
const IMAGE_DATA_URL_PATTERN = /^data:image\/([a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;

const decodeImageBuffer = (image: string): Buffer => {
  const match = image.match(IMAGE_DATA_URL_PATTERN);
  if (!match) {
    throw new Error('Invalid image data');
  }

  const base64Data = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
  if (estimatedBytes > MAX_CLIPBOARD_IMAGE_BYTES) {
    throw new Error('Image too large');
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (!buffer.length || buffer.length > MAX_CLIPBOARD_IMAGE_BYTES) {
    throw new Error('Invalid image data');
  }

  return buffer;
};

export default async function (requestData: LogicFuncProps<WriteImageRequest, boolean>) {
  const { image } = requestData.requestBody.body;
  if (!image) {
    throw new Error('Invalid image data');
  }

  return writeClipboardImage(decodeImageBuffer(image));
}
