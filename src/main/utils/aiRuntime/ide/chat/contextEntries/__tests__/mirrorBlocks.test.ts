/**
 * 附件引用块测试：blocks 与 parts 两条读取路径产出一致（发送路径 parity）
 *
 * 口径：
 * - 落库时由附件引用 parts 派生引用块（引用同一结构，不复制大负载）；
 * - 发送路径优先读 blocks，无 blocks 回退 parts 扫描，两条路径必须产出同一附件清单。
 */
import { refBlocksFromParts } from '../../../session/sessionMessageBlocksCore';
import type { MessageContentBlock } from '../../../session/sessionMessageBlocksCore';
import { attachmentRefsFromBlocks, attachmentRefsFromParts } from '../attachmentBlocks';

/** 带图片与文件附件的 parts（渲染层契约形状） */
const REF_PARTS: unknown[] = [
  { kind: 'image_ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' },
  { kind: 'file_ref', relPath: 'docs/b.md' },
  { kind: 'file_ref', relPath: '.yuna/ide-attachments/c.txt' },
  { type: 'text', text: '非附件分片' },
];

describe('refBlocksFromParts', () => {
  it('附件引用 parts 派生引用块，其余分片忽略', () => {
    expect(refBlocksFromParts(REF_PARTS)).toEqual([
      { type: 'image-ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' },
      { type: 'file-ref', relPath: 'docs/b.md' },
      { type: 'file-ref', relPath: '.yuna/ide-attachments/c.txt' },
    ]);
  });

  it('无附件引用 parts 返回 null（避免与 content 双写）', () => {
    expect(refBlocksFromParts([{ type: 'text', text: '你好' }])).toBeNull();
    expect(refBlocksFromParts(undefined)).toBeNull();
    expect(refBlocksFromParts(['bad'])).toBeNull();
  });
});

describe('附件引用读取 parity（blocks 优先 / parts 回退）', () => {
  it('两条路径对同一附件产出同一清单', () => {
    const blocks = refBlocksFromParts(REF_PARTS) as MessageContentBlock[];
    const fromBlocks = attachmentRefsFromBlocks(blocks);
    const fromParts = attachmentRefsFromParts(REF_PARTS);
    expect(fromBlocks.imageRefs).toEqual(fromParts.imageRefs);
    expect(fromBlocks.notes).toEqual(fromParts.notes);
    expect(fromBlocks.virtualFileRefPaths).toEqual(fromParts.virtualFileRefPaths);
    expect(fromBlocks.hasAny).toBe(true);
  });

  it('虚拟附件文件引用生成非工作区路径提示', () => {
    const refs = attachmentRefsFromParts([{ kind: 'file_ref', relPath: '.yuna/ide-attachments/c.txt' }]);
    expect(refs.virtualFileRefPaths).toEqual(['.yuna/ide-attachments/c.txt']);
    expect(refs.notes).toEqual(['[附件文件: c.txt（附件目录，非工作区路径）]']);
  });

  it('无附件信息时 hasAny 为假', () => {
    expect(attachmentRefsFromBlocks(undefined).hasAny).toBe(false);
    expect(attachmentRefsFromParts([{ type: 'text', text: '你好' }]).hasAny).toBe(false);
  });
});
