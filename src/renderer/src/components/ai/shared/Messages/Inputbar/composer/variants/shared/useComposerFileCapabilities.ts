// info Composer 文件能力 Hook
// info 根据模型能力推导 Composer 接受的文件类型
// info 基于 Cherry Studio useComposerFileCapabilities 设计迁移

import { useMemo } from 'react';

// info Composer 文件能力接口
export interface ComposerFileCapabilities {
  canAddImageFile: boolean;
  canAddTextFile: boolean;
  supportedExts: string[];
}

// info 文件扩展名常量
// info TODO: 从 @/shared/utils/file 导入真实的扩展名列表
const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'];
const audioExts = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'];
const videoExts = ['.mp4', '.webm', '.mov', '.avi', '.mkv'];
const documentExts = ['.pdf', '.doc', '.docx', '.txt', '.md', '.csv', '.xlsx', '.pptx'];
const textExts = ['.txt', '.md', '.json', '.xml', '.yaml', '.yml', '.js', '.ts', '.py', '.java', '.cpp'];

// info 全部文件扩展名
const ALL_FILE_EXTS = [...imageExts, ...audioExts, ...videoExts, ...documentExts, ...textExts];

// info 模型信息接口
interface ModelInfo {
  id: string;
  // info TODO: 从 @/shared/data/types/model 导入真实类型
  supportsVision?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
}

// info 判断是否为 Chat 模式（多模型参数）
interface ComposerFileCapabilitiesArgs {
  models: ModelInfo[];
  fallbackModel: ModelInfo | undefined;
}

// info 判断输入是否为多模型参数
function isMultiModelArgs(
  input: ModelInfo | undefined | ComposerFileCapabilitiesArgs,
): input is ComposerFileCapabilitiesArgs {
  return !!input && Array.isArray((input as ComposerFileCapabilitiesArgs).models);
}

// info 检查模型是否支持音频输入
// info TODO: 从 @/renderer/utils/model 导入真实的 isAudioModel
function isAudioModel(_model: ModelInfo): boolean {
  return false;
}

// info 检查模型是否支持视频输入
// info TODO: 从 @/renderer/utils/model 导入真实的 isVideoModel
function isVideoModel(_model: ModelInfo): boolean {
  return false;
}

// info 推导 Composer 接受的文件类型
// info Agent 模式：所有文件类型均可附加（通过文件路径转发）
// info Chat 模式：图片始终可用（OCR 回退），文档/文本始终提取，音频/视频按模型能力判断
export function useComposerFileCapabilities(model: ModelInfo | undefined): ComposerFileCapabilities;
export function useComposerFileCapabilities(args: ComposerFileCapabilitiesArgs): ComposerFileCapabilities;
export function useComposerFileCapabilities(
  input: ModelInfo | undefined | ComposerFileCapabilitiesArgs,
): ComposerFileCapabilities {
  const isChatSurface = isMultiModelArgs(input);
  const { models, fallbackModel } = isChatSurface
    ? input
    : { models: [] as ModelInfo[], fallbackModel: input };

  return useMemo(() => {
    // info Agent 模式：从磁盘读取附件 → 所有文件类型，任何活跃模型
    if (!isChatSurface) {
      const enabled = fallbackModel != null;
      return {
        canAddImageFile: enabled,
        canAddTextFile: enabled,
        supportedExts: enabled ? [...ALL_FILE_EXTS] : [],
      };
    }

    // info Chat 模式：按模型能力判断音频/视频
    const audio =
      models.length > 0
        ? models.every((m) => isAudioModel(m))
        : fallbackModel
          ? isAudioModel(fallbackModel)
          : false;
    const video =
      models.length > 0
        ? models.every((m) => isVideoModel(m))
        : fallbackModel
          ? isVideoModel(fallbackModel)
          : false;

    return {
      canAddImageFile: true,
      canAddTextFile: true,
      supportedExts: [
        ...imageExts,
        ...(audio ? audioExts : []),
        ...(video ? videoExts : []),
        ...documentExts,
        ...textExts,
      ],
    };
  }, [isChatSurface, models, fallbackModel]);
}