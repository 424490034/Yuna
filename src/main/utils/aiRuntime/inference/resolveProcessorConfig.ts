import { AIFileProcessorStore } from '../../nodeServer/store/ai/fileProcessor';
import { fileProcessorRegistry } from './FileProcessorRegistry';
import {
  FileProcessorHandler,
  FileProcessorFeature,
} from './FileProcessorHandler';

export interface ResolvedProcessorConfig {
  handler: FileProcessorHandler;
  overrides: Record<string, unknown>;
}

/**
 * 根据功能特性解析默认处理器配置
 * 优先级：用户设置 > 平台默认值 > 兜底第一个可用处理器
 * 对应 cherry-studio 的 resolveProcessorConfigByFeature()
 */
export async function resolveProcessorConfigByFeature(
  feature: FileProcessorFeature,
  processorId?: string,
): Promise<ResolvedProcessorConfig> {
  // 1. 如果指定了 processorId，直接使用
  if (processorId) {
    const handler = fileProcessorRegistry.get(processorId);
    if (!handler) {
      throw new Error(`Processor ${processorId} not found`);
    }
    if (!handler.supportedFeatures.includes(feature)) {
      throw new Error(
        `Processor ${processorId} does not support feature ${feature}`,
      );
    }
    const defaultProcessorId = await AIFileProcessorStore.getDefaultProcessor(feature);
    let overrides: Record<string, unknown> = {};
    if (defaultProcessorId === processorId) {
      const override = AIFileProcessorStore.getProcessorOverride(processorId);
      if (override) {
        overrides = { ...override };
      }
    }
    return { handler, overrides };
  }

  // 2. 从 store 读取用户设置的默认处理器
  const defaultProcessorId = await AIFileProcessorStore.getDefaultProcessor(feature);
  if (defaultProcessorId) {
    const handler = fileProcessorRegistry.get(defaultProcessorId);
    if (handler?.isAvailable() && handler.supportedFeatures.includes(feature)) {
      const override = AIFileProcessorStore.getProcessorOverride(defaultProcessorId);
      const overrides = override ? { ...override } : {};
      return { handler, overrides };
    }
  }

  // 3. 平台默认值：image_to_text 用 system（macOS/Windows）或 tesseract（Linux）
  if (feature === 'image_to_text') {
    const platformDefaultId = resolveDefaultImageToTextProcessor();
    const handler = fileProcessorRegistry.get(platformDefaultId);
    if (handler?.isAvailable()) {
      return { handler, overrides: {} };
    }
  }

  // 4. 最后兜底：返回第一个可用的处理器
  const available = fileProcessorRegistry.getAvailable(feature);
  if (available.length > 0) {
    return { handler: available[0], overrides: {} };
  }

  throw new Error(`No available processor for feature: ${feature}`);
}

/**
 * 解析平台默认的 image_to_text 处理器
 * 对应 cherry-studio 的 resolveDefaultImageToTextProcessor()
 * macOS/Windows → system, Linux → tesseract
 */
export function resolveDefaultImageToTextProcessor(): string {
  return process.platform === 'linux' ? 'tesseract' : 'system';
}

/**
 * 断言处理器可用且支持指定功能
 * 对应 cherry-studio 的 assertProcessorUsable()
 */
export function assertProcessorUsable(
  handler: FileProcessorHandler,
  feature: FileProcessorFeature,
): void {
  if (!handler.isAvailable()) {
    throw new Error(`Processor ${handler.id} is not available on this platform`);
  }
  if (!handler.supportedFeatures.includes(feature)) {
    throw new Error(`Processor ${handler.id} does not support feature ${feature}`);
  }
}

/**
 * 文件扩展名到输入类型的映射
 */
const EXTENSION_TO_INPUT_TYPE: Record<string, string> = {
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
  '.gif': 'image',
  '.bmp': 'image',
  '.webp': 'image',
  '.tiff': 'image',
  '.tif': 'image',
  '.pdf': 'pdf',
  '.doc': 'document',
  '.docx': 'document',
  '.xls': 'document',
  '.xlsx': 'document',
  '.ppt': 'document',
  '.pptx': 'document',
  '.txt': 'text',
  '.md': 'markdown',
  '.csv': 'text',
  '.html': 'text',
  '.htm': 'text',
  '.xml': 'text',
  '.json': 'text',
  '.yaml': 'text',
  '.yml': 'text',
}

/**
 * 获取文件路径对应的输入类型
 */
function getFileInputType(filePath: string): string | undefined {
  const ext = filePath.toLowerCase().split('.').pop()
  return ext ? EXTENSION_TO_INPUT_TYPE[`.${ext}`] : undefined
}

/**
 * 断言文件类型被处理器能力支持
 *
 * @param filePath 文件路径
 * @param capability 处理器能力配置
 * @throws Error 如果文件类型不被支持
 */
export function assertFileTypeSupported(
  filePath: string,
  capability: { inputs?: string[] },
): void {
  if (!capability.inputs || capability.inputs.length === 0) {
    // 没有声明 inputs 时，默认支持所有类型
    return
  }

  const fileInputType = getFileInputType(filePath)
  if (!fileInputType) {
    // 无法识别的文件类型，默认为不支持的
    throw new Error(`无法识别的文件类型: ${filePath}`)
  }

  if (!capability.inputs.includes(fileInputType)) {
    throw new Error(
      `文件类型 "${fileInputType}" 不被处理器支持。` +
      `支持的输入类型: ${capability.inputs.join(', ')}`,
    )
  }
}