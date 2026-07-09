import * as fs from 'node:fs';
import path from 'node:path';

export function isAudioFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return [
    '.mp3',
    '.wav',
    '.aac',
    '.ogg',
    '.flac',
    '.aiff',
    'aif',
    '.m4a',
    '.alac',
    '.ac3',
  ].includes(ext);
}

type Audios = {
  url: string;
  name: string;
  cover: string;
};

export function getAudiosByAudioUrl(audioUrl: string) {
  const directoryPath = path.dirname(audioUrl);
  const files = fs.readdirSync(directoryPath); // 读取目录内容
  const audios: Audios[] = [];
  files.forEach((file) => {
    const filePath = path.join(directoryPath, file);
    if (isAudioFile(filePath)) {
      const fileName = path.basename(filePath);
      if (filePath == audioUrl) {
        audios.unshift({
          url: `pearrec:///${filePath}`,
          name: fileName,
          cover: './imgs/music.png',
        });
      } else {
        audios.push({
          url: `pearrec:///${filePath}`,
          name: fileName,
          cover: './imgs/music.png',
        });
      }
    }
  });
  return audios;
}
