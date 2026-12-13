/**
 * @jest-environment node
 */
// info 面板图片部件单测：image_ref 部件形状与未知宽高置 0

import { buildImageRefPart } from '../panelImageParts';

describe('buildImageRefPart', () => {
  it('构造 image_ref 部件（宽高置 0、保留指纹）', () => {
    expect(
      buildImageRefPart({
        relPath: '.yuna/ide-attachments/a.png',
        mimeType: 'image/png',
        sizeBytes: 12,
        sha256: 'abc',
      }),
    ).toEqual({
      kind: 'image_ref',
      relPath: '.yuna/ide-attachments/a.png',
      mimeType: 'image/png',
      sizeBytes: 12,
      width: 0,
      height: 0,
      sha256: 'abc',
    });
  });
});
