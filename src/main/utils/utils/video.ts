import * as fs from 'node:fs';
import path, { basename, extname, join } from 'node:path';

type Videos = {
  url: string;
  name: string;
  index: number;
};

export function getVideosByVideoUrl(videoUrl: string) {
  const directoryPath = path.dirname(videoUrl);
  const files = fs.readdirSync(directoryPath); // 读取目录内容
  const videos: Videos[] = [];
  let index = 0;
  let currentIndex = 0;
  files.forEach((file) => {
    const filePath = join(directoryPath, file);
    function isVideoFile(filePath: string): boolean {
      const ext = extname(filePath).toLowerCase();
      return ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm'].includes(ext);
    }
    if (isVideoFile(filePath)) {
      const fileName = basename(filePath);
      if (filePath == videoUrl) currentIndex = index;
      videos.push({
        url: `pearrec://${filePath}`,
        index,
        name: fileName,
      });
      index++;
    }
  });

  return { videos, currentIndex };
}
