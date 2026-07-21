// info OCR 识别知识库中的图片文件
// info 遍历知识库中的图片文件，调用 OCR 服务提取文字后重新索引
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { reindexItem } from '../../../../ai/tools/repository/ReindexService';
import { fileProcessingService } from '../../../../aiRuntime/inference/FileProcessingService';
import { aiLogger } from '../../../../logger';

// info OCR 知识库请求参数
type OcrKnowledgeBaseRequest = {
  baseId: number;
};

// info OCR 处理结果
type OcrKnowledgeBaseResponse = {
  message: string;
  processed: number;
};

type OcrKnowledgeBaseProps = LogicFuncProps<
  OcrKnowledgeBaseResponse,
  OcrKnowledgeBaseRequest
>;

// info 图片文件扩展名列表
const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.bmp',
  '.webp',
  '.tiff',
  '.tif',
  '.svg',
]);

// info 判断是否为图片文件
function isImageFile(filePath: string): boolean {
  const ext = path.extname(filePath || '').toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

// info OCR 识别知识库中的图片文件
export default async function (requestData: OcrKnowledgeBaseProps) {
  const {
    requestBody: {
      body: { baseId },
    },
  } = requestData;

  try {
    // info 获取知识库所有项
    const items = await AIKnowledgeStore.getItemsByBaseId(baseId);

    // info 过滤图片文件（仅处理 type 为 file 的知识项）
    const imageItems = items.filter(
      (item) => item.type === 'file' && isImageFile(item.path),
    );

    if (imageItems.length === 0) {
      return { message: '没有找到图片文件', processed: 0 };
    }

    // info 获取知识库信息
    const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
    if (!base) {
      return { message: '知识库不存在', processed: 0 };
    }

    // info 处理每个图片：OCR 提取文字 → 写入临时文件 → 重新索引
    let processed = 0;
    const tempFiles: string[] = [];

    for (const item of imageItems) {
      try {
        // info 调用 OCR 服务提取图片文字
        const result = await fileProcessingService.processImage(item.path);
        const text = result.text?.trim();

        if (!text) {
          aiLogger.warn(
            `[OCR] 图片未提取到文字: itemId=${item.id}, path=${item.path}`,
          );
          continue;
        }

        // info 将 OCR 提取的文字写入临时 .txt 文件
        const tempDir = os.tmpdir();
        const tempFile = path.join(
          tempDir,
          `ocr_${item.id}_${Date.now()}.txt`,
        );
        fs.writeFileSync(tempFile, text, 'utf-8');
        tempFiles.push(tempFile);

        // info 通过 ReindexService 重新索引（使用临时文件作为内容源）
        // info 临时文件为 .txt 扩展名，ReindexService 会直接读取文本内容
        await reindexItem(base, item.id, tempFile);
        processed++;
      } catch (err) {
        aiLogger.error(
          `[OCR] 处理图片失败: itemId=${item.id}, error=${String(err)}`,
        );
      }
    }

    // info 清理临时文件
    for (const tf of tempFiles) {
      try {
        fs.unlinkSync(tf);
      } catch {
        // info 临时文件清理失败不影响主流程
      }
    }

    return {
      message: `OCR 处理完成，已处理 ${processed}/${imageItems.length} 个图片文件`,
      processed,
    };
  } catch (error) {
    aiLogger.error(`[OCR] OCR 处理失败: ${String(error)}`);
    return { message: `OCR 处理失败: ${String(error)}`, processed: 0 };
  }
}