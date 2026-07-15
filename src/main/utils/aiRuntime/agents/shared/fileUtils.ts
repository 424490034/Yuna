// info Feature Agent 共享的附件文件处理工具
// info 统一 app / terminal / edge 的「附件 → ImagePart + 文本清单 + 多模态组装」逻辑
// info AttachmentFile 镜像渲染端 FileUIPart（src/renderer/.../Inputbar/types.ts），主进程侧唯一权威定义
// info 风格对齐 promptFragments.ts（agents/shared/），纯函数、命名导出

import type { ImagePart } from 'ai';
import type { UserMessageContent } from '../../core/types';

// info 附件文件（与渲染端 FileUIPart 同构：name/type/data?/path?/size/uid）
// info data 为 base64 data URL（剪贴板粘贴等无本地路径场景）
// info path 为本地绝对路径（优先，供 fileProcessor 内联或工具按路径读取）
export interface AttachmentFile {
  name: string;
  type: string;
  data?: string;
  path?: string;
  size: number;
  uid: string;
}

// info 附件处理选项
// info allowPath：是否把仅有 path 的图片也内联为 ImagePart
// info   true（默认）— App / Terminal：消息经 createFeatureAgent.chat → buildMessages → resolveLocalFileParts，
// info                      path 会被读为 base64 内联
// info   false       — Edge：自循环每步重发消息，内联图片会按步燃烧 image token；
// info                      path-only 附件改走文本清单，模型按需用工具读取
// info includeImagePath：图片路径是否也写入文本清单（非多模态模型丢弃 ImagePart 后仍可感知图片路径）
// info   true（默认）— 所有图片路径写入清单，非多模态模型可据此调用工具按路径操作
// info   false       — 仅无可用源的图片进清单（旧行为，不推荐）
export interface AttachmentOptions {
  allowPath?: boolean;
  includeImagePath?: boolean;
}

// info 取图片附件可用的内联源（data 优先，allowPath 时回退 path）；非图片或无可用源返回 undefined
// info filesToImageParts 与 buildAttachmentManifest 共用此谓词，保证「已内联」判定一致
function inlinableImageSource(
  file: AttachmentFile,
  allowPath: boolean,
): string | undefined {
  if (!file.type.startsWith('image/')) return undefined;
  const src = file.data ?? (allowPath ? file.path : undefined);
  // info P0: 尾部反斜杠清洗（Windows 路径可能附带多余 \）
  if (typeof src === 'string' && src.length > 0) {
    return src.replace(/\\+$/, '');
  }
  return undefined;
}

// info 从附件中提取 ImagePart 列表
export function filesToImageParts(
  files?: AttachmentFile[],
  opts?: AttachmentOptions,
): ImagePart[] {
  if (!files?.length) return [];
  const allowPath = opts?.allowPath ?? true;
  const parts: ImagePart[] = [];
  for (const f of files) {
    const src = inlinableImageSource(f, allowPath);
    if (src) parts.push({ type: 'image' as const, image: src, mediaType: f.type });
  }
  return parts;
}

// info 构建附件清单文本段（列出附件信息含本地路径）
// info includeImagePath=true（默认）时图片也进清单，确保非多模态模型能感知图片路径
// info 返回 '' 表示无附件；调用方须与 filesToImageParts 传入相同的 allowPath
export function buildAttachmentManifest(
  files?: AttachmentFile[],
  opts?: AttachmentOptions,
): string {
  if (!files?.length) return '';
  const allowPath = opts?.allowPath ?? true;
  const includeImagePath = opts?.includeImagePath ?? true;

  // info 筛选需要进清单的文件
  const leftovers = files.filter((f) => {
    // info 非图片文件始终进清单
    if (!f.type.startsWith('image/')) return true;
    // info 图片文件：includeImagePath=true 时进清单；否则按原逻辑（无可用源的才进）
    if (includeImagePath) return true;
    return !inlinableImageSource(f, allowPath);
  });

  if (leftovers.length === 0) return '';
  return (
    '\n\n【用户附件】\n' +
    leftovers
      .map((f) => {
        const segs = [`  - ${f.name} (${f.type || '未知类型'})`];
        if (f.path) segs.push(`本地路径：${f.path}`);
        if (f.size) segs.push(`大小：${f.size} 字节`);
        return segs.join('，');
      })
      .join('\n')
  );
}

// info 组装多模态用户消息内容
// info 无图片时返回纯文本 string；有图片时返回 [TextPart, ...ImagePart]
export function assembleMultimodalContent(
  text: string,
  imageParts: ImagePart[],
): UserMessageContent {
  if (imageParts.length === 0) return text;
  return [{ type: 'text' as const, text }, ...imageParts];
}