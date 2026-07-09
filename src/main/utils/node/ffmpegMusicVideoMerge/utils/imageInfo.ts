import sharp from 'sharp';

// info 图片宽度获取
export const getImageResolution = async (
  filePath: string
): Promise<{ width?: number; height?: number }> => {
  try {
    const metadata = await sharp(filePath).metadata();
    const { width, height } = metadata;
    return { width, height };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('获取图片分辨率失败:', error);
    throw error;
  }
};

type Resolution = {
  width: number;
  height: number;
  label: string;
};

const resolutions: Resolution[] = [
  { width: 1024, height: 576, label: '1K' },
  { width: 1920, height: 1080, label: 'Full HD' },
  { width: 2048, height: 1080, label: '2K' },
  { width: 2048, height: 1080, label: 'DCI 2K' },
  { width: 2560, height: 1440, label: 'QHD' },
  { width: 3840, height: 2160, label: '4K UHD' },
  { width: 4096, height: 2160, label: '4K DCI' },
  { width: 7680, height: 4320, label: '8K UHD' },
  { width: 8192, height: 4320, label: '8K DCI' },
];
// info 适配分辨率获取
export function getClosestResolution(inputWidth: number): Resolution {
  // Find the closest resolution
  let closest = resolutions[0]; // Start with the first resolution

  for (let i = 1; i < resolutions.length; i++) {
    const current = resolutions[i];

    // If inputWidth is between two resolutions, take the higher one
    if (inputWidth <= current.width) {
      closest = current;
      break;
    }
  }

  return closest;
}
