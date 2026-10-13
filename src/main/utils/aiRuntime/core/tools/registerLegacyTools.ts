// info 将 ai/tools 下的所有旧工具注册到 ToolRegistry
// info 全部标记为 defer: 'always'，通过 meta-tools (tool_search/tool_inspect/tool_invoke) 按需发现
// info 使模型优先使用 MCP 工具和内置工具，旧工具作为后备

import type { ToolRegistry } from './ToolRegistry';
import type { ToolEntry } from './types';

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

// info openclaw - 开放爪工具
import { openclawBrowserTool } from '../../../ai/tools/openclaw/browser/tool';
import { openclawCanvasTool } from '../../../ai/tools/openclaw/canvas/tool';
import { openclawImageTool } from '../../../ai/tools/openclaw/image/tool';
import { openclawTtsTool } from '../../../ai/tools/openclaw/tts/tool';
import { webFetchTool } from '../../../ai/tools/openclaw/webFetch/tool';
import { webSearchTool } from '../../../ai/tools/openclaw/web/webSearchTool';

// info wallpaper - 壁纸工具
import { queryWallpaperList } from '../../../ai/tools/wallpaper/queryWallpaperList';
import { switchWallpaper } from '../../../ai/tools/wallpaper/switchWallpaper';
import { batchAddWallpapers } from '../../../ai/tools/wallpaper/batchAddWallpapers';
import { getWallpaperSettings } from '../../../ai/tools/wallpaper/getWallpaperSettings';
import { editWallpaperSetting } from '../../../ai/tools/wallpaper/editWallpaperSetting';

// info project - 项目管理工具
import { queryProjectList } from '../../../ai/tools/project/queryProjectList';
import { openProject } from '../../../ai/tools/project/openProject';
import { generateDailyReport } from '../../../ai/tools/project/generateDailyReport';

// info repository - 知识库工具
import { searchKnowledge } from '../../../ai/tools/repository/searchKnowledge';
import { listKnowledgeItems } from '../../../ai/tools/repository/listKnowledgeItems';
import { readKnowledgeItem } from '../../../ai/tools/repository/readKnowledgeItem';
import { updateKnowledgeFile } from '../../../ai/tools/repository/updateKnowledgeFile';

// info browserAutomation - 浏览器自动化工具
import { browserOpen } from '../../../ai/tools/basics/browserAutomation/browserOpen';
import { browserClose } from '../../../ai/tools/basics/browserAutomation/browserClose';
import { browserNavigate } from '../../../ai/tools/basics/browserAutomation/browserNavigate';
import { browserStartNetworkCapture } from '../../../ai/tools/basics/browserAutomation/browserStartNetworkCapture';
import { browserStopNetworkCapture } from '../../../ai/tools/basics/browserAutomation/browserStopNetworkCapture';
import { browserDownloadCaptured } from '../../../ai/tools/basics/browserAutomation/browserDownloadCaptured';

// info openclaw 兼容工具
import { openclawApplyPatchTool } from '../../../ai/tools/openclaw/applyPatch/tool';
import { openclawEditTool } from '../../../ai/tools/openclaw/edit/tool';
import { openclawGlobTool } from '../../../ai/tools/openclaw/glob/tool';
import { openclawGrepTool } from '../../../ai/tools/openclaw/grep/tool';

// info IDE 灰度开关：IDE 模式下旧文件工具被 IDE 代理五件套（read/write/edit/grep/glob）替代
import { getAiToolsMode } from '../../../ai/tools/ide/ideToolsConfig';
import {
  createIdeToolProxies,
  refreshIdeToolProxyDescriptions,
  type IdeToolDescribeRefreshResult,
} from '../../../ai/tools/ide/proxy/ideToolProxies';

// info 工具辅助函数 — 从 AnyAgentTool 构建 ToolEntry
// info 使用传值方式绑定 execute，防止循环引用
import { tool as aiTool } from 'ai';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { resolveToolInputSchema } from '../../../ai/tools/_shared/schemaResolver';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function legacyToEntry(toolDef: AnyAgentTool<any>, namespace: string): ToolEntry {
  const inputSchema = resolveToolInputSchema(toolDef.parameters);
  return {
    name: toolDef.name,
    namespace,
    description: toolDef.description,
    // info 所有旧工具始终延迟，不直接暴露给模型
    defer: 'always',
    // info old agent tools don't need featureType filtering - always available via meta-tools
    tool: aiTool({
      description: toolDef.description,
      inputSchema: inputSchema as Parameters<typeof aiTool>[0]['inputSchema'],
      execute: async (input: Record<string, unknown>) => {
        return toolDef.execute(input);
      },
    }),
  };
}

// info 旧文件工具注册（IDE 模式跳过：read/write/searchInFilesRg 由 IDE 代理五件套接管）
function legacyFileToolEntries(): ToolEntry[] {
  if (getAiToolsMode() === 'ide') return [];
  return [
    legacyToEntry(readFile, 'legacy.basics'),
    legacyToEntry(writeFile, 'legacy.basics'),
    legacyToEntry(searchInFilesRg, 'legacy.basics'),
  ];
}

// info openclaw 文件编辑类工具注册（IDE 模式跳过：edit/glob/grep 由 IDE 代理接管）
function legacyOpenclawFileToolEntries(): ToolEntry[] {
  if (getAiToolsMode() === 'ide') return [];
  return [
    legacyToEntry(openclawEditTool, 'legacy.openclaw'),
    legacyToEntry(openclawGlobTool, 'legacy.openclaw'),
    legacyToEntry(openclawGrepTool, 'legacy.openclaw'),
  ];
}

// info IDE 代理工具注册（仅 IDE 模式；IdeToolWorkerClient 懒启动，注册期不会拉起 worker 进程）
// info IDE 专用包装把 description/inputSchema 定义为 getter 透传 proxy 对象：
// info describe 分档刷新（edit hashline→replace 变体）写回 proxy 后，每轮序列化无需重建包装即生效
/** 已注册 IDE 代理工具实例组（供 refreshRegisteredOmpProxyDescriptions 按模型刷新） */
let registeredOmpProxyTools: AnyAgentTool[] = [];

/** 在目标对象上定义 getter，读取时透传源对象对应属性的当前值 */
function defineForwardGetter(target: object, key: string, source: object): void {
  Object.defineProperty(target, key, {
    get: () => (source as Record<string, unknown>)[key],
    configurable: true,
  });
}

/** IDE 代理工具专用 ToolEntry 构建：ToolEntry.description 与 aiTool 包装的 description/inputSchema 均 getter 化 */
function ideProxyToEntry(toolDef: AnyAgentTool, namespace: string): ToolEntry {
  const entry = legacyToEntry(toolDef, namespace);
  defineForwardGetter(entry, 'description', toolDef);
  const wrappedTool = entry.tool as Record<string, unknown>;
  defineForwardGetter(wrappedTool, 'description', toolDef);
  // info inputSchema getter：每次从 proxy 当前 parameters 现算（edit 分档变体 schema 即时生效）
  Object.defineProperty(wrappedTool, 'inputSchema', {
    get: () =>
      resolveToolInputSchema(toolDef.parameters) as Parameters<typeof aiTool>[0]['inputSchema'],
    configurable: true,
  });
  return entry;
}

function ideProxyToolEntries(): ToolEntry[] {
  if (getAiToolsMode() !== 'ide') return [];
  registeredOmpProxyTools = createIdeToolProxies();
  return registeredOmpProxyTools.map((proxyTool) =>
    ideProxyToEntry(proxyTool, 'legacy.ide'),
  );
}

/** 按本轮活跃模型刷新已注册 IDE 代理工具分档描述（IDE describe 帧，fail-open；未注册返回 null） */
export async function refreshRegisteredOmpProxyDescriptions(
  model?: string,
): Promise<IdeToolDescribeRefreshResult | null> {
  if (registeredOmpProxyTools.length === 0) return null;
  return refreshIdeToolProxyDescriptions(registeredOmpProxyTools, { model });
}

// info 注册所有旧工具到 ToolRegistry
export function registerLegacyTools(registry: ToolRegistry): void {
  const entries: ToolEntry[] = [
    // info basics 分组 — 系统与文件操作
    legacyToEntry(executeCommand, 'legacy.basics'),
    ...legacyFileToolEntries(),
    legacyToEntry(appendFile, 'legacy.basics'),
    legacyToEntry(createDirectories, 'legacy.basics'),
    legacyToEntry(listDirectory, 'legacy.basics'),
    legacyToEntry(getSystemInfo, 'legacy.basics'),
    legacyToEntry(getCurrentTime, 'legacy.basics'),
    legacyToEntry(openBrowser, 'legacy.basics'),
    legacyToEntry(openCmd, 'legacy.basics'),
    legacyToEntry(openPowerShell, 'legacy.basics'),
    legacyToEntry(openProjectTerminal, 'legacy.basics'),
    legacyToEntry(downloadFile, 'legacy.basics'),
    legacyToEntry(takeScreenshot, 'legacy.basics'),
    legacyToEntry(confirmOperation, 'legacy.basics'),
    legacyToEntry(deletePath, 'legacy.basics'),
    legacyToEntry(movePath, 'legacy.basics'),
    legacyToEntry(copyPath, 'legacy.basics'),
    legacyToEntry(checkPathExists, 'legacy.basics'),
    legacyToEntry(openPath, 'legacy.basics'),
    legacyToEntry(httpRequest, 'legacy.basics'),
    legacyToEntry(searchInFiles, 'legacy.basics'),
    legacyToEntry(hostStaticResource, 'legacy.basics'),
    legacyToEntry(analyzeWebPage, 'legacy.basics'),

    // info systemApp 分组
    legacyToEntry(getSystemSoftware, 'legacy.system'),
    legacyToEntry(openSoftware, 'legacy.system'),

    // info fileType 分组
    legacyToEntry(detectFileType, 'legacy.file'),
    legacyToEntry(imageFormatTool, 'legacy.file'),
    legacyToEntry(imageCompressTool, 'legacy.file'),

    // info ffmpeg 分组
    legacyToEntry(ffmpegVersion, 'legacy.ffmpeg'),
    legacyToEntry(ffprobeDuration, 'legacy.ffmpeg'),
    legacyToEntry(ffprobeMediaInfo, 'legacy.ffmpeg'),
    legacyToEntry(getVideoCover, 'legacy.ffmpeg'),
    legacyToEntry(videoToGif, 'legacy.ffmpeg'),
    legacyToEntry(replaceVideoAudio, 'legacy.ffmpeg'),
    legacyToEntry(mergeAudiosWithTimeline, 'legacy.ffmpeg'),
    legacyToEntry(imagesToVideo, 'legacy.ffmpeg'),
    legacyToEntry(trimVideo, 'legacy.ffmpeg'),
    legacyToEntry(extractAudioFromVideo, 'legacy.ffmpeg'),
    legacyToEntry(concatVideos, 'legacy.ffmpeg'),
    legacyToEntry(mergeSubtitleTool, 'legacy.ffmpeg'),
    legacyToEntry(transcodeVideo, 'legacy.ffmpeg'),
    legacyToEntry(runFfCommand, 'legacy.ffmpeg'),

    // info pandoc 分组
    legacyToEntry(pandocEnsureInstalled, 'legacy.pandoc'),
    legacyToEntry(pandocVersion, 'legacy.pandoc'),
    legacyToEntry(pandocConvertFile, 'legacy.pandoc'),
    legacyToEntry(pandocMarkdownToPdfChromium, 'legacy.pandoc'),
    legacyToEntry(pandocUrlToMarkdown, 'legacy.pandoc'),
    legacyToEntry(pandocMarkdownToDocx, 'legacy.pandoc'),
    legacyToEntry(pandocDocxToMarkdown, 'legacy.pandoc'),
    legacyToEntry(pandocMarkdownToEpub, 'legacy.pandoc'),
    legacyToEntry(pandocEpubToText, 'legacy.pandoc'),

    // info openclaw 分组
    legacyToEntry(openclawBrowserTool, 'legacy.openclaw'),
    legacyToEntry(openclawCanvasTool, 'legacy.openclaw'),
    legacyToEntry(openclawImageTool, 'legacy.openclaw'),
    legacyToEntry(openclawTtsTool, 'legacy.openclaw'),
    legacyToEntry(webFetchTool, 'legacy.openclaw'),
    legacyToEntry(webSearchTool, 'legacy.openclaw'),
    legacyToEntry(openclawApplyPatchTool, 'legacy.openclaw'),
    ...legacyOpenclawFileToolEntries(),

    // info wallpaper 分组
    legacyToEntry(queryWallpaperList, 'legacy.wallpaper'),
    legacyToEntry(switchWallpaper, 'legacy.wallpaper'),
    legacyToEntry(batchAddWallpapers, 'legacy.wallpaper'),
    legacyToEntry(getWallpaperSettings, 'legacy.wallpaper'),
    legacyToEntry(editWallpaperSetting, 'legacy.wallpaper'),

    // info project 分组
    legacyToEntry(queryProjectList, 'legacy.project'),
    legacyToEntry(openProject, 'legacy.project'),
    legacyToEntry(generateDailyReport, 'legacy.project'),

    // info repository 分组
    legacyToEntry(searchKnowledge, 'legacy.repository'),
    legacyToEntry(listKnowledgeItems, 'legacy.repository'),
    legacyToEntry(readKnowledgeItem, 'legacy.repository'),
    legacyToEntry(updateKnowledgeFile, 'legacy.repository'),

    // info browserAutomation 分组
    legacyToEntry(browserOpen, 'legacy.browser'),
    legacyToEntry(browserClose, 'legacy.browser'),
    legacyToEntry(browserNavigate, 'legacy.browser'),
    legacyToEntry(browserStartNetworkCapture, 'legacy.browser'),
    legacyToEntry(browserStopNetworkCapture, 'legacy.browser'),
    legacyToEntry(browserDownloadCaptured, 'legacy.browser'),

    // info IDE 代理分组（仅 IDE 模式生效）
    ...ideProxyToolEntries(),
  ];

  registry.registerAll(entries);
}
