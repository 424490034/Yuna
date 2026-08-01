import { File, FileCode2, FileImage, FileJson, FileSpreadsheet, FileText, FileType2, Presentation } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';

// info 文件类型常量
const FILE_TYPE = {
  IMAGE: 'image',
  DOCUMENT: 'document',
  TEXT: 'text',
} as const;

// info 文件 Token 展示信息接口
export interface FileTokenPresentation {
  // info 展示变体
  variant: string;
  // info 内联图标
  icon: ReactNode;
  // info 预览图标
  previewIcon: ReactNode;
  // info 容器样式类
  containerClassName: string;
  // info 图标样式类
  iconClassName: string;
  // info 类型标签
  typeLabel: string;
  // info 预览 URL（图片类型）
  previewUrl?: string;
}

// info 文件 Token 图标样式
const fileTokenIconClassName = 'size-3 shrink-0 text-current';

// info 文件 Token 容器样式
const fileTokenContainerClassName = 'border-border bg-background hover:bg-accent';

// info 文件 Token 视觉预设
interface FileTokenVisualPreset {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: true }>;
  iconClassName: string;
  defaultTypeLabel: string;
  displayExtensions?: readonly string[];
}

// info 各文件类型变体的视觉预设
const fileTokenVisualPresetByVariant: Record<string, FileTokenVisualPreset> = {
  image: {
    icon: FileImage,
    iconClassName: 'bg-cyan-100 text-cyan-700',
    defaultTypeLabel: 'IMAGE',
    displayExtensions: ['avif', 'bmp', 'gif', 'heic', 'heif', 'jpeg', 'jpg', 'png', 'svg', 'webp'],
  },
  word: {
    icon: FileType2,
    iconClassName: 'bg-blue-100 text-blue-700',
    defaultTypeLabel: 'WORD',
    displayExtensions: ['doc', 'docx'],
  },
  excel: {
    icon: FileSpreadsheet,
    iconClassName: 'bg-green-100 text-green-700',
    defaultTypeLabel: 'EXCEL',
    displayExtensions: ['csv', 'xls', 'xlsx'],
  },
  powerpoint: {
    icon: Presentation,
    iconClassName: 'bg-orange-100 text-orange-700',
    defaultTypeLabel: 'PPT',
    displayExtensions: ['ppt', 'pptx'],
  },
  pdf: {
    icon: FileText,
    iconClassName: 'bg-red-100 text-red-700',
    defaultTypeLabel: 'PDF',
    displayExtensions: ['pdf'],
  },
  markdown: {
    icon: FileText,
    iconClassName: 'bg-gray-100 text-gray-700',
    defaultTypeLabel: 'MD',
    displayExtensions: ['markdown', 'md', 'mdx'],
  },
  json: {
    icon: FileJson,
    iconClassName: 'bg-violet-100 text-violet-700',
    defaultTypeLabel: 'JSON',
    displayExtensions: ['json', 'jsonl'],
  },
  code: {
    icon: FileCode2,
    iconClassName: 'bg-indigo-100 text-indigo-700',
    defaultTypeLabel: 'CODE',
    displayExtensions: ['css', 'go', 'html', 'java', 'js', 'jsx', 'py', 'rs', 'ts', 'tsx', 'xml', 'yaml', 'yml'],
  },
  document: {
    icon: FileText,
    iconClassName: 'bg-slate-100 text-slate-700',
    defaultTypeLabel: 'DOCUMENT',
  },
  text: {
    icon: FileText,
    iconClassName: 'bg-info-subtle text-info',
    defaultTypeLabel: 'TEXT',
    displayExtensions: ['log', 'text', 'txt'],
  },
  fallback: {
    icon: File,
    iconClassName: 'bg-accent text-muted-foreground',
    defaultTypeLabel: 'FILE',
  },
};

// info 文件 Token 变体类型
type FileTokenVariant = keyof typeof fileTokenVisualPresetByVariant;

// info 扩展名到变体的映射
const fileTokenVariantByExtension = new Map<string, FileTokenVariant>(
  Object.entries(fileTokenVisualPresetByVariant).flatMap(([variant, preset]) => {
    const displayExtensions = 'displayExtensions' in preset ? preset.displayExtensions : undefined;
    return (displayExtensions ?? []).map((extension) => [extension, variant as FileTokenVariant]);
  }),
);

// info 简化的附件接口
interface ComposerAttachmentLike {
  ext?: string;
  type?: string;
  path?: string;
  size?: number;
  name?: string;
  origin_name?: string;
  composerFileKind?: string;
}

// info 获取规范化文件扩展名
function getNormalizedFileExtension(file: ComposerAttachmentLike | undefined, fallbackLabel: string): string {
  const extension = file?.ext || fallbackLabel.match(/\.[^.]+$/)?.[0] || '';
  return extension.replace(/^\./, '').toLowerCase();
}

// info 获取文件扩展名标签（大写）
function getFileExtensionLabel(file: ComposerAttachmentLike | undefined, fallbackLabel: string): string {
  return getNormalizedFileExtension(file, fallbackLabel).toUpperCase();
}

// info 获取文件预览 URL（仅图片类型）
function getFilePreviewUrl(
  file: ComposerAttachmentLike | undefined,
  _fallbackLabel: string,
  previewUrl?: string,
): string | undefined {
  if (file?.type !== FILE_TYPE.IMAGE) return undefined;
  if (previewUrl) return previewUrl;
  return undefined;
}

// info 获取文件 Token 变体
function getFileTokenVariant(file: ComposerAttachmentLike | undefined, fallbackLabel: string): FileTokenVariant {
  const extension = getNormalizedFileExtension(file, fallbackLabel);
  const extensionVariant = fileTokenVariantByExtension.get(extension);

  if (file?.type === FILE_TYPE.IMAGE) return 'image';
  if (extensionVariant) return extensionVariant;
  if (file?.type === FILE_TYPE.DOCUMENT) return 'document';
  if (file?.type === FILE_TYPE.TEXT) return 'text';

  return 'fallback';
}

// info 获取文件 Token 展示信息
export function getFileTokenPresentation(
  file: ComposerAttachmentLike | undefined,
  fallbackLabel: string,
  previewUrl?: string,
): FileTokenPresentation {
  const extensionLabel = getFileExtensionLabel(file, fallbackLabel);
  const variant = getFileTokenVariant(file, fallbackLabel);
  const preset = fileTokenVisualPresetByVariant[variant];
  const Icon = preset.icon;

  return {
    variant,
    icon: <Icon className={fileTokenIconClassName} aria-hidden />,
    previewIcon: <Icon className="size-7" aria-hidden />,
    containerClassName: fileTokenContainerClassName,
    iconClassName: preset.iconClassName,
    typeLabel: extensionLabel || preset.defaultTypeLabel,
    previewUrl: variant === 'image' ? getFilePreviewUrl(file, fallbackLabel, previewUrl) : undefined,
  };
}