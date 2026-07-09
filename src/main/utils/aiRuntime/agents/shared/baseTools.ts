import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';

// info basics - 系统与文件操作
import { executeCommand } from '../../../ai/tools/basics/executeCommand';
import { readFile } from '../../../ai/tools/basics/readFile';
import { writeFile } from '../../../ai/tools/basics/writeFile';
import { appendFile } from '../../../ai/tools/basics/appendFile';
import { createDirectories } from '../../../ai/tools/basics/createDirectories';
import { listDirectory } from '../../../ai/tools/basics/listDirectory';
import { getSystemInfo } from '../../../ai/tools/basics/getSystemInfo';
import { getCurrentTime } from '../../../ai/tools/basics/getCurrentTime';
import { openBrowser } from '../../../ai/tools/basics/openBrowser';
import { openCmd } from '../../../ai/tools/basics/openCmd';
import { openPowerShell } from '../../../ai/tools/basics/openPowerShell';
import { openProjectTerminal } from '../../../ai/tools/basics/openProjectTerminal';
import { downloadFile } from '../../../ai/tools/basics/downloadFile';
import { takeScreenshot } from '../../../ai/tools/basics/takeScreenshot';
import { confirmOperation } from '../../../ai/tools/basics/confirmOperation';
import { deletePath } from '../../../ai/tools/basics/deletePath';
import { movePath } from '../../../ai/tools/basics/movePath';
import { copyPath } from '../../../ai/tools/basics/copyPath';
import { checkPathExists } from '../../../ai/tools/basics/checkPathExists';
import { openPath } from '../../../ai/tools/basics/openPath';
import { httpRequest } from '../../../ai/tools/basics/httpRequest';
import { searchInFiles } from '../../../ai/tools/basics/searchInFiles';
import { searchInFilesRg } from '../../../ai/tools/basics/searchInFilesRg';
import { hostStaticResource } from '../../../ai/tools/basics/hostStaticResource';
import { analyzeWebPage } from '../../../ai/tools/basics/analyzeWebPage';

// info systemApp - 系统应用管理
import { getSystemSoftware } from '../../../ai/tools/systemApp/getSystemSoftware';
import { openSoftware } from '../../../ai/tools/systemApp/openSoftware';

// info fileType - 文件类型检测与图片处理
import { detectFileType } from '../../../ai/tools/fileType/detectFileType';
import { imageFormatTool } from '../../../ai/tools/fileType/imageFormatTool';
import { imageCompressTool } from '../../../ai/tools/fileType/imageCompressTool';

// info ffmpeg - 音视频处理
import { ffmpegVersion } from '../../../ai/tools/ffmpeg/ffmpegVersion';
import { ffprobeDuration } from '../../../ai/tools/ffmpeg/ffprobeDuration';
import { ffprobeMediaInfo } from '../../../ai/tools/ffmpeg/ffprobeMediaInfo';
import { getVideoCover } from '../../../ai/tools/ffmpeg/getVideoCover';
import { videoToGif } from '../../../ai/tools/ffmpeg/videoToGif';
import { replaceVideoAudio } from '../../../ai/tools/ffmpeg/replaceVideoAudio';
import { mergeAudiosWithTimeline } from '../../../ai/tools/ffmpeg/mergeAudiosWithTimeline';
import { imagesToVideo } from '../../../ai/tools/ffmpeg/imagesToVideo';
import { trimVideo } from '../../../ai/tools/ffmpeg/trimVideo';
import { extractAudioFromVideo } from '../../../ai/tools/ffmpeg/extractAudioFromVideo';
import { concatVideos } from '../../../ai/tools/ffmpeg/concatVideos';
import { mergeSubtitleTool } from '../../../ai/tools/ffmpeg/mergeSubtitle';
import { transcodeVideo } from '../../../ai/tools/ffmpeg/transcodeVideo';
import { runFfCommand } from '../../../ai/tools/ffmpeg/runFfCommand';

// info pandoc - 文档转换
import { pandocEnsureInstalled } from '../../../ai/tools/pandoc/pandocEnsureInstalled';
import { pandocVersion } from '../../../ai/tools/pandoc/pandocVersion';
import { pandocConvertFile } from '../../../ai/tools/pandoc/pandocConvertFile';
import { pandocMarkdownToPdfChromium } from '../../../ai/tools/pandoc/pandocMarkdownToPdfChromium';
import { pandocUrlToMarkdown } from '../../../ai/tools/pandoc/pandocUrlToMarkdown';
import { pandocMarkdownToDocx } from '../../../ai/tools/pandoc/pandocMarkdownToDocx';
import { pandocDocxToMarkdown } from '../../../ai/tools/pandoc/pandocDocxToMarkdown';
import { pandocMarkdownToEpub } from '../../../ai/tools/pandoc/pandocMarkdownToEpub';
import { pandocEpubToText } from '../../../ai/tools/pandoc/pandocEpubToText';

// info 共享基础工具集（basics + systemApp + fileType + ffmpeg + pandoc）
// info 所有 Feature Agent 均可使用，各 Agent 在此基础上叠加专有工具
const baseToolList: AnyAgentTool[] = [
  // info 系统与文件操作
  executeCommand as AnyAgentTool,
  readFile as AnyAgentTool,
  writeFile as AnyAgentTool,
  appendFile as AnyAgentTool,
  createDirectories as AnyAgentTool,
  listDirectory as AnyAgentTool,
  getSystemInfo as AnyAgentTool,
  getCurrentTime as AnyAgentTool,
  openBrowser as AnyAgentTool,
  openCmd as AnyAgentTool,
  openPowerShell as AnyAgentTool,
  openProjectTerminal as AnyAgentTool,
  downloadFile as AnyAgentTool,
  takeScreenshot as AnyAgentTool,
  confirmOperation as AnyAgentTool,
  deletePath as AnyAgentTool,
  movePath as AnyAgentTool,
  copyPath as AnyAgentTool,
  checkPathExists as AnyAgentTool,
  openPath as AnyAgentTool,
  httpRequest as AnyAgentTool,
  searchInFiles as AnyAgentTool,
  searchInFilesRg as AnyAgentTool,
  hostStaticResource as AnyAgentTool,
  analyzeWebPage as AnyAgentTool,

  // info 系统应用管理
  getSystemSoftware as AnyAgentTool,
  openSoftware as AnyAgentTool,

  // info 文件类型检测与图片处理
  detectFileType as AnyAgentTool,
  imageFormatTool as AnyAgentTool,
  imageCompressTool as AnyAgentTool,

  // info 音视频处理
  ffmpegVersion as AnyAgentTool,
  ffprobeDuration as AnyAgentTool,
  ffprobeMediaInfo as AnyAgentTool,
  getVideoCover as AnyAgentTool,
  videoToGif as AnyAgentTool,
  replaceVideoAudio as AnyAgentTool,
  mergeAudiosWithTimeline as AnyAgentTool,
  imagesToVideo as AnyAgentTool,
  trimVideo as AnyAgentTool,
  extractAudioFromVideo as AnyAgentTool,
  concatVideos as AnyAgentTool,
  mergeSubtitleTool as AnyAgentTool,
  transcodeVideo as AnyAgentTool,
  runFfCommand as AnyAgentTool,

  // info 文档转换
  pandocEnsureInstalled as AnyAgentTool,
  pandocVersion as AnyAgentTool,
  pandocConvertFile as AnyAgentTool,
  pandocMarkdownToPdfChromium as AnyAgentTool,
  pandocUrlToMarkdown as AnyAgentTool,
  pandocMarkdownToDocx as AnyAgentTool,
  pandocDocxToMarkdown as AnyAgentTool,
  pandocMarkdownToEpub as AnyAgentTool,
  pandocEpubToText as AnyAgentTool,
];

// info 获取共享基础工具集
export function getBaseTools(): AnyAgentTool[] {
  return baseToolList;
}
