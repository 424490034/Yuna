// info 智能文件操作标签 — 按附件类型自动生成可点击操作提示
// info 从旧 AIChat/consts/fileSupport.ts 迁移到 shared Inputbar

export type FileKind = 'video' | 'audio' | 'image' | 'markdown' | 'document' | 'other';

export interface AttachmentInfo {
  uid: string;
  name: string;
  ext: string;
  kind: FileKind;
}

export interface SupportTagItem {
  key: string;
  label: string;
  buildText: () => string;
}

export interface SupportGroup {
  key: string;
  title: string;
  tags: SupportTagItem[];
}

const videoExts = new Set(['.mp4', '.mov', '.mkv', '.avi', '.flv', '.webm', '.mpeg', '.mpg', '.m4v', '.ts']);

const audioExts = new Set(['.mp3', '.wav', '.aac', '.flac', '.m4a', '.ogg', '.opus', '.wma']);

const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tiff', '.svg']);

const markdownExts = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mkdn', '.mdtxt']);

const documentExts = new Set(['.docx', '.pdf', '.epub', '.txt', '.json', '.csv', '.xlsx', '.pptx']);

export const extractBaseName = (fileName: string): string => {
  const text = fileName || '';
  const parts = text.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || '';
};

export const extractExt = (fileName: string): string => {
  const base = extractBaseName(fileName) || fileName;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx === -1) return '';
  return base.slice(dotIdx).toLowerCase();
};

export const classifyFileKind = (ext: string): FileKind => {
  if (videoExts.has(ext)) return 'video';
  if (audioExts.has(ext)) return 'audio';
  if (imageExts.has(ext)) return 'image';
  if (markdownExts.has(ext)) return 'markdown';
  if (documentExts.has(ext)) return 'document';
  return 'other';
};

const buildAnalyzeText = (fileName: string) =>
  `请分析文件「${fileName}」的内容/结构，输出关键信息与可执行的下一步建议。`;

export const buildSupportGroups = (attachments: AttachmentInfo[]): SupportGroup[] => {
  if (!attachments.length) return [];

  const singleGroups: SupportGroup[] = attachments.map((file) => {
    const tags: SupportTagItem[] = [];

    if (file.kind === 'video') {
      tags.push(
        { key: 'trimVideo', label: '剪辑', buildText: () => `请对视频「${file.name}」进行剪辑：将视频从 0s 截取到 30s，输出为新文件。` },
        { key: 'getVideoCover', label: '封面截取', buildText: () => `请对视频「${file.name}」截取封面：在 3s 处截取一帧，导出为 jpg。` },
        { key: 'extractAudioFromVideo', label: '提取音频', buildText: () => `请从视频「${file.name}」提取音频，导出为 mp3。` },
        { key: 'transcodeVideo', label: '转码', buildText: () => `请将视频「${file.name}」转码为 mp4（H.264），保持画面比例不变。` },
        { key: 'videoToGif', label: '转GIF', buildText: () => `请将视频「${file.name}」从 0s 到 5s 转为 gif，并尽量控制文件大小。` },
      );
    } else if (file.kind === 'audio') {
      tags.push(
        { key: 'trimAudio', label: '剪辑', buildText: () => `请对音频「${file.name}」进行剪辑：将音频从 0s 截取到 30s，输出为新文件。` },
        { key: 'ffprobeMediaInfo', label: '媒体信息', buildText: () => `请读取音频「${file.name}」的媒体信息（时长、采样率、声道、编码），并总结。` },
        { key: 'analyze', label: '分析', buildText: () => buildAnalyzeText(file.name) },
      );
    } else if (file.kind === 'image') {
      tags.push(
        { key: 'imageCompressTool', label: '压缩', buildText: () => `请压缩图片「${file.name}」，尽量减小体积并保持可接受清晰度，输出为新文件。` },
        { key: 'imageFormatTool', label: '转格式', buildText: () => `请将图片「${file.name}」转换为 webp 格式并输出为新文件。` },
        { key: 'analyze', label: '分析', buildText: () => buildAnalyzeText(file.name) },
      );
    } else if (file.kind === 'markdown') {
      tags.push(
        { key: 'mdSummary', label: '总结要点', buildText: () => `请阅读 Markdown「${file.name}」，总结关键要点（分点列出），并给出可执行建议。` },
        { key: 'mdOutline', label: '提取目录', buildText: () => `请为 Markdown「${file.name}」生成目录大纲（按层级列出标题）。` },
        { key: 'pandocMarkdownToPdfChromium', label: '转PDF', buildText: () => `请将 Markdown「${file.name}」转换为 PDF 并输出为新文件。` },
        { key: 'pandocMarkdownToDocx', label: '转Word', buildText: () => `请将 Markdown「${file.name}」转换为 docx 并输出为新文件。` },
      );
    } else if (file.ext === '.docx') {
      tags.push(
        { key: 'docxToMarkdown', label: '转Markdown', buildText: () => `请将 Word「${file.name}」转换为 Markdown，并输出为新文件。` },
        { key: 'analyze', label: '分析', buildText: () => buildAnalyzeText(file.name) },
      );
    } else if (file.ext === '.epub') {
      tags.push(
        { key: 'epubToText', label: '转文本', buildText: () => `请将 EPUB「${file.name}」提取为纯文本，并输出为新文件。` },
        { key: 'analyze', label: '分析', buildText: () => buildAnalyzeText(file.name) },
      );
    } else {
      tags.push(
        { key: 'analyze', label: '分析', buildText: () => buildAnalyzeText(file.name) },
        { key: 'extract', label: '提取信息', buildText: () => `请从文件「${file.name}」中提取关键信息，并按"结论/证据/建议"格式输出。` },
      );
    }

    return { key: `file-${file.uid}`, title: file.name, tags };
  });

  const videoFiles = attachments.filter((f) => f.kind === 'video');
  const audioFiles = attachments.filter((f) => f.kind === 'audio');
  const imageFiles = attachments.filter((f) => f.kind === 'image');

  const multiTags: SupportTagItem[] = [];

  if (videoFiles.length >= 2) {
    const names = videoFiles.map((f) => `「${f.name}」`).join('、');
    multiTags.push({ key: 'concatVideos', label: '拼接视频', buildText: () => `请将以下视频按顺序拼接为一个新视频：${names}。输出为新文件。` });
  }

  if (audioFiles.length >= 2) {
    const names = audioFiles.map((f) => `「${f.name}」`).join('、');
    multiTags.push({ key: 'mergeAudiosWithTimeline', label: '合并音频', buildText: () => `请将以下音频按顺序合并为一个新音频：${names}。输出为新文件。` });
  }

  if (imageFiles.length >= 2) {
    const names = imageFiles.map((f) => `「${f.name}」`).join('、');
    multiTags.push({ key: 'imagesToVideo', label: '图片转视频', buildText: () => `请将以下图片按顺序合成为一个视频：${names}。每张停留 2 秒，输出为 mp4。` });
  }

  return multiTags.length > 0
    ? [...singleGroups, { key: 'multi-files', title: '多文件', tags: multiTags }]
    : singleGroups;
};