/**
 * @jest-environment node
 */
import path from 'node:path';
import { collectActiveControlProtection } from '../cleanup/aria2Control';

describe('aria2 控制文件保护', () => {
  it('BT 任务控制文件由 bittorrent.info.name 推导', async () => {
    const dir = '/downloads/demo';
    const source = {
      tellActive: async () => [
        {
          gid: '1111111111111111',
          status: 'active',
          dir,
          bittorrent: { info: { name: 'demo-file.bin' } },
          files: [{ path: '/elsewhere/ignored.bin' }],
        },
      ],
      tellWaiting: async () => [],
      tellStopped: async () => [],
    };

    const protection = await collectActiveControlProtection(source);

    expect(protection.files).toEqual([
      path.join(dir, 'demo-file.bin.aria2'),
    ]);
    expect(protection.dirs).toEqual([]);
  });
});
