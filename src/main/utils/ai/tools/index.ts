import { executeCommand } from './basics/executeCommand';
import { readFile } from './basics/readFile';
import { writeFile } from './basics/writeFile';
import { createDirectories } from './basics/createDirectories';
import { listDirectory } from './basics/listDirectory';
import { getSystemInfo } from './basics/getSystemInfo';
import { getCurrentTime } from './basics/getCurrentTime';
import { openBrowser } from './basics/openBrowser';
import { openCmd } from './basics/openCmd';
import { openPowerShell } from './basics/openPowerShell';
import { openProjectTerminal } from './basics/openProjectTerminal';
import { downloadFile } from './basics/downloadFile';
import { takeScreenshot } from './basics/takeScreenshot';
import { desktopInspect } from './computer/desktopInspect';
import { desktopControl } from './computer/desktopControl';
import {
  browserClose,
  browserDownloadCaptured,
  browserNavigate,
  browserOpen,
  browserStartNetworkCapture,
  browserStopNetworkCapture,
} from './basics/browserAutomation';
import { queryWallpaperList } from './wallpaper/queryWallpaperList';
import { switchWallpaper } from './wallpaper/switchWallpaper';
import { queryProjectList } from './project/queryProjectList';
import { openProject } from './project/openProject';
import { generateDailyReport } from './project/generateDailyReport';
import { searchKnowledge } from './repository/searchKnowledge';
import { listKnowledgeItems } from './repository/listKnowledgeItems';
import { readKnowledgeItem } from './repository/readKnowledgeItem';
import { readConcept } from './repository/readConcept';
import { grepConcept } from './repository/grepConcept';
import { updateKnowledgeFile } from './repository/updateKnowledgeFile';
import { manageKnowledgeItem } from './repository/manageKnowledgeItem';
import { confirmOperation } from './basics/confirmOperation';
import { deletePath } from './basics/deletePath';
import { movePath } from './basics/movePath';
import { copyPath } from './basics/copyPath';
import { checkPathExists } from './basics/checkPathExists';
import { appendFile } from './basics/appendFile';
import { httpRequest } from './basics/httpRequest';
import { searchInFiles } from './basics/searchInFiles';
import { searchInFilesRg } from './basics/searchInFilesRg';
import { openPath } from './basics/openPath';
import { hostStaticResource } from './basics/hostStaticResource';
import { getSystemSoftware } from './systemApp/getSystemSoftware';
import { openSoftware } from './systemApp/openSoftware';
import { analyzeWebPage } from './basics/analyzeWebPage';
import type { ModelMessage, ToolSet, Tool } from 'ai';
import path from 'node:path';
import type { AnyAgentTool } from './_shared/toolTypes';
import { resolveToolInputSchema } from './_shared/schemaResolver';
import { detectFileType } from './fileType/detectFileType';
import { imageFormatTool } from './fileType/imageFormatTool';
import { imageCompressTool } from './fileType/imageCompressTool';
import { ffmpegVersion } from './ffmpeg/ffmpegVersion';
import { ffprobeDuration } from './ffmpeg/ffprobeDuration';
import { ffprobeMediaInfo } from './ffmpeg/ffprobeMediaInfo';
import { getVideoCover } from './ffmpeg/getVideoCover';
import { videoToGif } from './ffmpeg/videoToGif';
import { replaceVideoAudio } from './ffmpeg/replaceVideoAudio';
import { mergeAudiosWithTimeline } from './ffmpeg/mergeAudiosWithTimeline';
import { imagesToVideo } from './ffmpeg/imagesToVideo';
import { trimVideo } from './ffmpeg/trimVideo';
import { extractAudioFromVideo } from './ffmpeg/extractAudioFromVideo';
import { concatVideos } from './ffmpeg/concatVideos';
import { mergeSubtitleTool } from './ffmpeg/mergeSubtitle';
import { transcodeVideo } from './ffmpeg/transcodeVideo';
import { runFfCommand } from './ffmpeg/runFfCommand';
import { pandocEnsureInstalled } from './pandoc/pandocEnsureInstalled';
import { pandocVersion } from './pandoc/pandocVersion';
import { pandocConvertFile } from './pandoc/pandocConvertFile';
import { pandocMarkdownToPdfChromium } from './pandoc/pandocMarkdownToPdfChromium';
import { pandocUrlToMarkdown } from './pandoc/pandocUrlToMarkdown';
import { pandocMarkdownToDocx } from './pandoc/pandocMarkdownToDocx';
import { pandocDocxToMarkdown } from './pandoc/pandocDocxToMarkdown';
import { pandocMarkdownToEpub } from './pandoc/pandocMarkdownToEpub';
import { pandocEpubToText } from './pandoc/pandocEpubToText';
import {
  openclawBrowserTool,
  openclawCanvasTool,
  openclawImageTool,
  openclawTtsTool,
  webFetchTool,
  webSearchTool,
} from './openclaw';
/**
 * 将 AnyAgentTool 转换为 ai 包期望的 Tool 格式
 * ai 包内部会调用 asSchema(tool.inputSchema).jsonSchema 提取 JSON Schema 给模型
 * AnyAgentTool.parameters 可能是 Zod schema / AI SDK Schema 包装 / 纯 JSON Schema 三种形态
 * 统一用 resolveToolInputSchema 处理，避免裸 JSON Schema 触发 asSchema 走到 schema() 分支抛 "schema is not a function"
 * @param tool - AnyAgentTool 格式的工具
 * @returns ai 包期望的 Tool 格式
 */
function convertToAiTool(tool: AnyAgentTool<unknown>): Tool<unknown, unknown> {
  return {
    description: tool.description,
    inputSchema: resolveToolInputSchema(tool.parameters),
    execute: async (input: unknown) => {
      return tool.execute(input);
    },
  } as unknown as Tool<unknown, unknown>;
}

/**
 * 批量转换工具对象为 ai 包格式
 * @param toolsRecord - 工具对象记录
 * @returns 转换后的 ToolSet
 */
function convertToolsToAiFormat(
  toolsRecord: Record<string, AnyAgentTool<unknown>>,
): ToolSet {
  const result: Record<string, Tool<unknown, unknown>> = {};

  for (const [name, tool] of Object.entries(toolsRecord)) {
    result[name] = convertToAiTool(tool);
  }

  return result as unknown as ToolSet;
}

// info 基础工具
const baseTools = {
  executeCommand,
  readFile,
  writeFile,
  createDirectories,
  listDirectory,
  getSystemInfo,
  getCurrentTime,
  openBrowser,
  openCmd,
  openPowerShell,
  openProjectTerminal,
  downloadFile,
  takeScreenshot,
  desktopInspect,
  desktopControl,
  browserOpen,
  browserNavigate,
  browserStartNetworkCapture,
  browserStopNetworkCapture,
  browserDownloadCaptured,
  browserClose,
  queryWallpaperList,
  switchWallpaper,
  queryProjectList,
  openProject,
  generateDailyReport,
  searchKnowledge,
  listKnowledgeItems,
  readKnowledgeItem,
  readConcept,
  grepConcept,
  updateKnowledgeFile,
  manageKnowledgeItem,
  confirmOperation,
  deletePath,
  movePath,
  copyPath,
  checkPathExists,
  appendFile,
  httpRequest,
  searchInFiles,
  searchInFilesRg,
  openPath,
  hostStaticResource,
  analyzeWebPage,
  getSystemSoftware,
  openSoftware,
  webFetch: webFetchTool,
  webSearch: webSearchTool,
  webBrowser: openclawBrowserTool,
  webImage: openclawImageTool,
  webTts: openclawTtsTool,
  webCanvas: openclawCanvasTool,
};

const fileTypeTools = {
  detectFileType,
  imageFormatTool,
  imageCompressTool,
};

const ffmpegTools = {
  ffmpegVersion,
  ffprobeDuration,
  ffprobeMediaInfo,
  getVideoCover,
  videoToGif,
  replaceVideoAudio,
  mergeAudiosWithTimeline,
  imagesToVideo,
  trimVideo,
  extractAudioFromVideo,
  concatVideos,
  mergeSubtitleTool,
  transcodeVideo,
  runFfCommand,
};

const pandocTools = {
  pandocEnsureInstalled,
  pandocVersion,
  pandocConvertFile,
  pandocMarkdownToPdfChromium,
  pandocUrlToMarkdown,
  pandocMarkdownToDocx,
  pandocDocxToMarkdown,
  pandocMarkdownToEpub,
  pandocEpubToText,
};

function extractMarkedFilePaths(messages: ModelMessage[]): string[] {
  const results: string[] = [];
  for (const message of messages) {
    const content = message.content;
    if (typeof content !== 'string') continue;

    const lines = content.split(/\r?\n/);
    let collecting = false;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        collecting = false;
        continue;
      }

      const markerMatch = line.match(/^(文件路径|file\s*path)\s*:\s*(.*)$/i);
      if (markerMatch) {
        collecting = true;
        const tail = (markerMatch[2] || '').trim();
        if (tail) {
          results.push(tail);
        }
        continue;
      }

      if (!collecting) continue;

      const looksAbsolute =
        /^[a-z]:[\\/]/i.test(line) || /^\\\\/.test(line) || /^\//.test(line);
      if (looksAbsolute) {
        results.push(line);
      }
    }
  }

  return results;
}

function containsMarkdownFile(filePaths: string[]): boolean {
  const markdownExts = new Set([
    '.md',
    '.markdown',
    '.mdown',
    '.mkd',
    '.mkdn',
    '.mdtxt',
  ]);
  return filePaths.some((p) => markdownExts.has(path.extname(p).toLowerCase()));
}

function containsMediaFile(filePaths: string[]): boolean {
  const mediaExts = new Set([
    '.mp4',
    '.mov',
    '.mkv',
    '.avi',
    '.flv',
    '.webm',
    '.mpeg',
    '.mpg',
    '.m4v',
    '.ts',
    '.mp3',
    '.wav',
    '.aac',
    '.flac',
    '.m4a',
    '.ogg',
    '.opus',
    '.wma',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.bmp',
    '.tiff',
    '.svg',
  ]);
  return filePaths.some((p) => mediaExts.has(path.extname(p).toLowerCase()));
}

// info 获取基础工具（根据配置动态添加 webRead）
function getBaseTools(): ToolSet {
  return convertToolsToAiFormat(
    baseTools as Record<string, AnyAgentTool<unknown>>,
  );
}

export function getTools(messages: ModelMessage[]): ToolSet {
  const baseToolsResult = getBaseTools();
  const markedFilePaths = extractMarkedFilePaths(messages);
  if (markedFilePaths.length > 0) {
    const enablePandoc = containsMarkdownFile(markedFilePaths);
    const enableFfmpeg = containsMediaFile(markedFilePaths);

    if (enablePandoc && enableFfmpeg) {
      return convertToolsToAiFormat({
        ...baseTools,
        ...fileTypeTools,
        ...ffmpegTools,
        ...pandocTools,
      } as Record<string, AnyAgentTool<unknown>>);
    }
    if (enableFfmpeg) {
      return convertToolsToAiFormat({
        ...baseTools,
        ...fileTypeTools,
        ...ffmpegTools,
      } as Record<string, AnyAgentTool<unknown>>);
    }
    if (enablePandoc) {
      return convertToolsToAiFormat({
        ...baseTools,
        ...fileTypeTools,
        ...pandocTools,
      } as Record<string, AnyAgentTool<unknown>>);
    }
    return convertToolsToAiFormat({ ...baseTools, ...fileTypeTools } as Record<
      string,
      AnyAgentTool<unknown>
    >);
  }
  return baseToolsResult;
}

export const tools = getTools([]);
