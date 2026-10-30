// info 结构化发送片段夹具：覆盖文本、知识库、文档项、文件与图片元数据
import type { YunaPanelSendSegments } from '../../types';

// info 发送片段：含知识库引用与文件/图片元数据，用于断言 chat:send 载荷
export const STRUCTURED_SEND_SEGMENTS: YunaPanelSendSegments = [
  { id: 'seg-text-1', kind: 'text', text: '请结合' },
  { id: 'seg-kb', kind: 'knowledge_base', baseId: 12, name: '产品库' },
  { id: 'seg-file', kind: 'file', path: 'docs/spec.md', label: '规格说明' },
  {
    id: 'seg-image',
    kind: 'file',
    path: 'assets/shot.png',
    imageMeta: {
      mimeType: 'image/png',
      sizeBytes: 1024,
      width: 320,
      height: 200,
      sha256: 'sha-fixture',
    },
  },
  { id: 'seg-kbi', kind: 'knowledge_item', itemId: 'item-9', baseId: 12, name: '接口文档' },
  { id: 'seg-text-2', kind: 'text', text: '总结' },
];

// info 片段派生的知识库 id 期望值
export const STRUCTURED_BASE_IDS = [12];
// info 片段派生的知识库文档项 id 期望值
export const STRUCTURED_ITEM_IDS = ['item-9'];
