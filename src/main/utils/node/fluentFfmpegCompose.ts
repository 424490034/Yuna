/* eslint-disable no-console */
import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import os from 'os';
import { promises as fs } from 'fs';
import { v4 as uuidV4 } from 'uuid';
import {
  VideoTaskStatus,
  VideoTaskStatusDict,
} from '../nodeServer/types/video/taskStatus';
import { GeneralProgress } from '../nodeServer/store/progress/generalProgress';
import { ComposeTaskListModel } from '../nodeServer/store/video/compose/taskList';
import { getAudioDuration } from './ffmpegMusicVideoMerge/utils/audioInfo';
import { getVideoInfo } from './ffmpegMusicVideoMerge/utils/videoInfo';
import { FONT_FOLDER_PATH } from '../../config/config';

export type ComposeMode = 'video' | 'audio';
export type SubtitleStyle = 'default' | 'bold' | 'shadow';
export type FontSizeMode = 'auto' | 'custom';

export type FluentComposeProps = {
  videoPath: string;
  audioPath: string;
  subtitlePath?: string;
  mode: ComposeMode;
  audioStart?: number;
  audioEnd?: number;
  subtitleStyle: SubtitleStyle;
  fontSizeMode: FontSizeMode;
  customFontSize?: number;
  exportPath: string;
  rename: string;
  taskId?: string;
};

const parseTimemarkToSeconds = (timemark: string): number => {
  if (!timemark || timemark === 'N/A') return 0;
  const [h = '0', m = '0', s = '0'] = timemark.split(':');
  const [secStr = '0', fracStr = '0'] = s.split(/[.,]/);
  const hours = parseInt(h, 10) || 0;
  const minutes = parseInt(m, 10) || 0;
  const seconds = parseInt(secStr, 10) || 0;
  const frac = parseInt(fracStr, 10) || 0;
  const scale = fracStr ? Math.pow(10, fracStr.length) : 1;
  return hours * 3600 + minutes * 60 + seconds + frac / scale;
};

const buildForceStyle = (style: SubtitleStyle, fontSize: number): string => {
  let forceStyle = `FontName=Source Han Sans CN,FontSize=${fontSize}`;
  if (style === 'default') {
    forceStyle +=
      ',PrimaryColour=0xffffff,OutlineColour=0x000000,BackColour=0x80000000,Outline=2,Shadow=1,MarginV=50';
  } else if (style === 'bold') {
    forceStyle +=
      ',PrimaryColour=0xffffff,OutlineColour=0x000000,BackColour=0x80000000,Bold=1,Outline=2,Shadow=1,MarginV=50';
  } else if (style === 'shadow') {
    forceStyle +=
      ',PrimaryColour=0xffffff,OutlineColour=0x000000,BackColour=0x80000000,Outline=3,Shadow=2,MarginV=50';
  }
  return forceStyle;
};

const escapeFilterPath = (p: string): string =>
  p.replace(/\\/g, '\\\\').replace(/:/g, '\\:');

const formatSrtTime = (seconds: number): string => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${hours.toString().padStart(2, '0')}:${minutes
    .toString()
    .padStart(2, '0')}:${secs.toString().padStart(2, '0')},${ms
    .toString()
    .padStart(3, '0')}`;
};

const convertLrcToSrt = (lrcContent: string): string => {
  const lines = lrcContent.split('\n');
  const subtitles: string[] = [];
  let index = 1;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    const match = line.match(/\[(\d{2}):(\d{2})\.(\d{2})\](.*)/);
    if (match) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const centiseconds = parseInt(match[3], 10);
      const text = match[4].trim();
      if (text) {
        const startTime = minutes * 60 + seconds + centiseconds / 100;
        const endTime = startTime + 3;
        const startSrt = formatSrtTime(startTime);
        const endSrt = formatSrtTime(endTime);
        subtitles.push(`${index}\n${startSrt} --> ${endSrt}\n${text}\n`);
        index += 1;
      }
    }
  }
  return subtitles.join('\n');
};

const computePlayRes = (
  videoWidth: number,
  videoHeight: number,
): {
  x: number;
  y: number;
} => {
  let x = videoWidth;
  let y = videoHeight;
  if (videoWidth >= 3840 && videoHeight >= 2160) {
    x = 2560;
    y = 1440;
  } else if (videoWidth >= 2560 && videoHeight >= 1440) {
    x = 1920;
    y = 1080;
  } else if (videoWidth >= 1920 && videoHeight >= 1080) {
    x = 1440;
    y = 810;
  } else if (videoWidth >= 1440 && videoHeight >= 810) {
    x = 1280;
    y = 720;
  } else if (videoWidth >= 1280 && videoHeight >= 720) {
    x = 854;
    y = 480;
  } else if (videoWidth >= 854 && videoHeight >= 480) {
    x = 640;
    y = 360;
  }
  return { x, y };
};

const normalizeAss = (
  assContent: string,
  videoWidth: number,
  videoHeight: number,
  targetFontSize: number,
): string => {
  const { x, y } = computePlayRes(videoWidth, videoHeight);
  const lines = assContent.split('\n');
  const result: string[] = [];
  let inScriptInfo = false;
  let inV4Styles = false;
  let inEvents = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmedLine = line.trim();
    if (trimmedLine === '[Script Info]') {
      inScriptInfo = true;
      inV4Styles = false;
      inEvents = false;
      result.push(line);
      continue;
    }
    if (trimmedLine === '[V4+ Styles]') {
      inScriptInfo = false;
      inV4Styles = true;
      inEvents = false;
      result.push(line);
      continue;
    }
    if (trimmedLine === '[Events]') {
      inScriptInfo = false;
      inV4Styles = false;
      inEvents = true;
      result.push(line);
      continue;
    }
    if (trimmedLine.startsWith('[') && trimmedLine.endsWith(']')) {
      inScriptInfo = false;
      inV4Styles = false;
      inEvents = false;
      result.push(line);
      continue;
    }
    if (inScriptInfo) {
      if (trimmedLine.startsWith('PlayResX:')) {
        result.push(`PlayResX: ${x}`);
        continue;
      }
      if (trimmedLine.startsWith('PlayResY:')) {
        result.push(`PlayResY: ${y}`);
        continue;
      }
      result.push(line);
      continue;
    }
    if (inV4Styles && trimmedLine.startsWith('Style:')) {
      const parts = line.split(',');
      if (parts.length >= 23) {
        parts[1] = 'Source Han Sans CN';
        parts[2] = targetFontSize.toString();
        result.push(parts.join(','));
        continue;
      }
    }
    if (
      inEvents &&
      (trimmedLine.startsWith('Dialogue:') ||
        trimmedLine.startsWith('Comment:'))
    ) {
      let processedLine = line;
      processedLine = processedLine.replace(/\\fs\d+/g, '');
      processedLine = processedLine.replace(/\\fscx\d+/g, '');
      processedLine = processedLine.replace(/\\fscy\d+/g, '');
      processedLine = processedLine.replace(/\\fn[^\\}]+/g, '');
      processedLine = processedLine.replace(/\\r[^\\}]+/g, '');
      processedLine = processedLine.replace(/\{,+\}/g, '{}');
      processedLine = processedLine.replace(/\{[^}]*\}/g, (m) => {
        const content = m.slice(1, -1).trim();
        return content ? m : '';
      });
      if (!processedLine.includes('{')) {
        const lastCommaIndex = processedLine.lastIndexOf(',');
        if (lastCommaIndex !== -1) {
          const beforeText = processedLine.substring(0, lastCommaIndex + 1);
          const afterText = processedLine.substring(lastCommaIndex + 1);
          processedLine = `${beforeText}{\\fad(500,500)}${afterText}`;
        }
      } else {
        processedLine = processedLine.replace(
          /\{([^}]*)\}/g,
          (match, content) => {
            if (String(content).includes('\\fad')) return match;
            const c = String(content).trim();
            if (c) return `{${c}\\fad(500,500)}`;
            return '{\\fad(500,500)}';
          },
        );
      }
      result.push(processedLine);
      continue;
    }
    result.push(line);
  }
  return result.join('\n');
};

const normalizeAssSubtitle = (
  assContent: string,
  videoWidth: number,
  videoHeight: number,
  targetFontSize: number,
): string => {
  if (!assContent.includes('[Script Info]')) {
    const header = `[Script Info]\nTitle: Subtitle\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Source Han Sans CN,${targetFontSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
    return header + assContent;
  }
  return normalizeAss(assContent, videoWidth, videoHeight, targetFontSize);
};

const prepareSubtitleFile = async (
  originalPath: string,
  videoWidth: number | undefined,
  videoHeight: number | undefined,
  targetFontSize: number,
  uuid: string,
): Promise<string> => {
  const ext = path.extname(originalPath).toLowerCase();
  const content = await fs.readFile(originalPath, 'utf-8');
  let outExt = ext;
  let outContent = content;
  if (ext === '.lrc') {
    outContent = convertLrcToSrt(content);
    outExt = '.srt';
  } else if (ext === '.ass') {
    outContent = normalizeAssSubtitle(
      content,
      videoWidth || 1920,
      videoHeight || 1080,
      targetFontSize,
    );
  }
  const outDir = path.join(os.tmpdir(), 'yuan-platform');
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `${uuid}${outExt}`);
  await fs.writeFile(outPath, outContent, 'utf-8');
  return outPath;
};

export async function fluentComposeRun(
  props: FluentComposeProps,
): Promise<{ uuid: string; output: string }> {
  const {
    videoPath,
    audioPath,
    subtitlePath,
    mode,
    audioStart,
    audioEnd,
    subtitleStyle,
    fontSizeMode,
    customFontSize,
    exportPath,
    rename,
  } = props;

  const uuid = uuidV4().replaceAll('-', '');
  const audioCodecExt =
    path.extname(audioPath).toLowerCase() === '.flac' ? '.mkv' : '.mp4';
  const output = path.join(exportPath, `${rename}${audioCodecExt}`);

  const videoInfo = await getVideoInfo(videoPath);
  const audioDuration = await getAudioDuration(audioPath);
  const targetDuration =
    mode === 'audio' ? audioDuration : videoInfo.duration || 0;

  const fontSize =
    fontSizeMode === 'custom' && customFontSize ? customFontSize : 36;
  const forceStyle = buildForceStyle(subtitleStyle, fontSize);

  let subtitlePathForFilter = subtitlePath;
  if (subtitlePath) {
    subtitlePathForFilter = await prepareSubtitleFile(
      subtitlePath,
      videoInfo.width,
      videoInfo.height,
      fontSize,
      uuid,
    );
  }

  // 初始化进度
  GeneralProgress.add(uuid, {
    progress: 0,
    status: VideoTaskStatus.Formating,
    meta: { name: rename, videoPath, audioPath, subtitlePath },
  });

  return new Promise((resolve, reject) => {
    const cmd = ffmpeg();

    if (mode === 'video') {
      cmd.input(videoPath);
      if (audioStart && audioStart > 0) {
        cmd.inputOptions([`-ss ${audioStart}`]);
      }
      cmd.input(audioPath);
      if (audioEnd && audioEnd > (audioStart || 0)) {
        cmd.outputOptions([`-t ${audioEnd - (audioStart || 0)}`]);
      }

      if (subtitlePathForFilter) {
        cmd.videoCodec('libx264');
        cmd.outputOptions([`-map 0:v:0`, `-map 1:a:0`, '-shortest']);
        const fontDir = path.dirname(FONT_FOLDER_PATH);
        const escapedSubtitle = escapeFilterPath(subtitlePathForFilter);
        const escapedFontDir = escapeFilterPath(fontDir);
        cmd.videoFilters(
          `subtitles=filename='${escapedSubtitle}':fontsdir='${escapedFontDir}':force_style='${forceStyle}'`,
        );
        cmd.audioCodec('aac');
      } else {
        cmd.outputOptions([
          '-c:v copy',
          `-map 0:v:0`,
          `-map 1:a:0`,
          '-shortest',
        ]);
        cmd.audioCodec('aac');
      }
    } else {
      cmd.input(videoPath);
      cmd.inputOptions(['-stream_loop -1']);
      cmd.input(audioPath);
      if (subtitlePathForFilter) {
        cmd.videoCodec('libx264');
        const fontDir = path.dirname(FONT_FOLDER_PATH);
        const escapedSubtitle = escapeFilterPath(subtitlePathForFilter);
        const escapedFontDir = escapeFilterPath(fontDir);
        cmd.videoFilters(
          `subtitles=filename='${escapedSubtitle}':fontsdir='${escapedFontDir}':force_style='${forceStyle}'`,
        );
      } else {
        cmd.videoCodec('libx264');
      }
      cmd.audioCodec('aac');
      cmd.outputOptions(['-shortest']);
    }

    cmd
      .output(output)
      .on('progress', (progress) => {
        const seconds = parseTimemarkToSeconds(
          progress.timemark || '00:00:00.00',
        );
        const percent = Math.min(
          100,
          Math.max(0, Math.round((seconds / (targetDuration || 1)) * 100)),
        );
        GeneralProgress.update(uuid, { progress: percent });
      })
      .on('end', () => {
        GeneralProgress.update(uuid, {
          progress: 100,
          status: VideoTaskStatus.Done,
        });
        resolve({ uuid, output });
      })
      .on('error', (err) => {
        GeneralProgress.update(uuid, { status: VideoTaskStatus.Error });
        reject(err);
      })
      .run();
  });
}

export function fluentComposeStart(props: FluentComposeProps): {
  uuid: string;
} {
  const {
    videoPath,
    audioPath,
    subtitlePath,
    mode,
    audioStart,
    audioEnd,
    subtitleStyle,
    fontSizeMode,
    customFontSize,
    exportPath,
    rename,
  } = props;

  const uuid = uuidV4().replaceAll('-', '');
  const audioCodecExt =
    path.extname(audioPath).toLowerCase() === '.flac' ? '.mkv' : '.mp4';
  const output = path.join(exportPath, `${rename}${audioCodecExt}`);

  const fontSize =
    fontSizeMode === 'custom' && customFontSize ? customFontSize : 36;
  const forceStyle = buildForceStyle(subtitleStyle, fontSize);

  GeneralProgress.add(uuid, {
    progress: 0,
    status: VideoTaskStatus.Formating,
    meta: { name: rename, videoPath, audioPath, subtitlePath },
  });

  if (props.taskId) {
    ComposeTaskListModel.edit(props.taskId, {
      uuid,
      status: VideoTaskStatus.Formating,
      statusDict: VideoTaskStatusDict[VideoTaskStatus.Formating],
    });
  }

  (async () => {
    const videoInfo = await getVideoInfo(videoPath);
    const audioDuration = await getAudioDuration(audioPath);
    const targetDuration =
      mode === 'audio' ? audioDuration : videoInfo.duration || 0;

    let subtitlePathForFilter = subtitlePath;
    if (subtitlePath) {
      subtitlePathForFilter = await prepareSubtitleFile(
        subtitlePath,
        videoInfo.width,
        videoInfo.height,
        fontSize,
        uuid,
      );
    }

    const cmd = ffmpeg();

    if (mode === 'video') {
      cmd.input(videoPath);
      if (audioStart && audioStart > 0) {
        cmd.inputOptions([`-ss ${audioStart}`]);
      }
      cmd.input(audioPath);
      if (audioEnd && audioEnd > (audioStart || 0)) {
        cmd.outputOptions([`-t ${audioEnd - (audioStart || 0)}`]);
      }

      if (subtitlePathForFilter) {
        cmd.videoCodec('libx264');
        cmd.outputOptions([`-map 0:v:0`, `-map 1:a:0`, '-shortest']);
        const fontDir = path.dirname(FONT_FOLDER_PATH);
        const escapedSubtitle = escapeFilterPath(subtitlePathForFilter);
        const escapedFontDir = escapeFilterPath(fontDir);
        cmd.videoFilters(
          `subtitles=filename='${escapedSubtitle}':fontsdir='${escapedFontDir}':force_style='${forceStyle}'`,
        );
        cmd.audioCodec('aac');
      } else {
        cmd.outputOptions([
          '-c:v copy',
          `-map 0:v:0`,
          `-map 1:a:0`,
          '-shortest',
        ]);
        cmd.audioCodec('aac');
      }
    } else {
      cmd.input(videoPath);
      cmd.inputOptions(['-stream_loop -1']);
      cmd.input(audioPath);
      if (subtitlePathForFilter) {
        cmd.videoCodec('libx264');
        const fontDir = path.dirname(FONT_FOLDER_PATH);
        const escapedSubtitle = escapeFilterPath(subtitlePathForFilter);
        const escapedFontDir = escapeFilterPath(fontDir);
        cmd.videoFilters(
          `subtitles=filename='${escapedSubtitle}':fontsdir='${escapedFontDir}':force_style='${forceStyle}'`,
        );
      } else {
        cmd.videoCodec('libx264');
      }
      cmd.audioCodec('aac');
      cmd.outputOptions(['-shortest']);
    }

    cmd
      .output(output)
      .on('progress', (progress) => {
        const seconds = parseTimemarkToSeconds(
          progress.timemark || '00:00:00.00',
        );
        const percent = Math.min(
          100,
          Math.max(0, Math.round((seconds / (targetDuration || 1)) * 100)),
        );
        GeneralProgress.update(uuid, { progress: percent });
      })
      .on('end', () => {
        GeneralProgress.update(uuid, {
          progress: 100,
          status: VideoTaskStatus.Done,
        });
        if (props.taskId) {
          ComposeTaskListModel.edit(props.taskId, {
            status: VideoTaskStatus.Done,
            statusDict: VideoTaskStatusDict[VideoTaskStatus.Done],
          });
        }
      })
      .on('error', (error) => {
        console.log(error);
        GeneralProgress.update(uuid, { status: VideoTaskStatus.Error });
        if (props.taskId) {
          ComposeTaskListModel.edit(props.taskId, {
            status: VideoTaskStatus.Error,
            statusDict: VideoTaskStatusDict[VideoTaskStatus.Error],
          });
        }
      })
      .run();
  })().catch(() => {
    GeneralProgress.update(uuid, { status: VideoTaskStatus.Error });
    if (props.taskId) {
      ComposeTaskListModel.edit(props.taskId, {
        status: VideoTaskStatus.Error,
        statusDict: VideoTaskStatusDict[VideoTaskStatus.Error],
      });
    }
  });

  return { uuid };
}
