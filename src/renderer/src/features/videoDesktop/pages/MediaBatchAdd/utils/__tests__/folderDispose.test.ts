import { folderDisposeFormat } from '../folderDispose';

it('期望返回筛选后的图片和视频地址,当传入本地地址库时', () => {
  const result = folderDisposeFormat([
    'D:\\mp4\\壁纸\\1cca0261eea69c1e37a7a876c216bed5_preview.mp4',
    'D:\\mp4\\壁纸\\1e6ac4833c83eab1cc8d6da074bc687b_preview.mp4',
    'D:\\mp4\\壁纸\\1f240dcd3c2a1c48cab51855c7c071573493111913253800.jpg',
    'D:\\mp4\\壁纸\\20240829220119.png',
    'D:\\mp4\\壁纸\\20240829220446.png',
    'D:\\mp4\\壁纸\\20240905101027.png',
    'D:\\mp4\\壁纸\\20240905101206.png',
  ]);

  expect(result).toEqual({
    images: [
      'D:\\mp4\\壁纸\\1f240dcd3c2a1c48cab51855c7c071573493111913253800.jpg',
      'D:\\mp4\\壁纸\\20240829220119.png',
      'D:\\mp4\\壁纸\\20240829220446.png',
      'D:\\mp4\\壁纸\\20240905101027.png',
      'D:\\mp4\\壁纸\\20240905101206.png',
    ],
    videos: [
      'D:\\mp4\\壁纸\\1cca0261eea69c1e37a7a876c216bed5_preview.mp4',
      'D:\\mp4\\壁纸\\1e6ac4833c83eab1cc8d6da074bc687b_preview.mp4',
    ],
  });
});
