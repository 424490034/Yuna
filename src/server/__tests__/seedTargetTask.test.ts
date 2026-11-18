/**
 * @jest-environment node
 */
import { updateSeedTarget } from '../core/seedTargetTask';
import { createFakeRpc } from './helpers/fakeRpc';

describe('seed target task errors', () => {
  it('已完成任务更新做种目标映射为 409 冲突', async () => {
    const fake = createFakeRpc({
      stopped: [
        {
          gid: '1111111111111111',
          status: 'complete',
          infoHash: 'abcdef',
          bittorrent: { info: { name: 'demo' } },
        },
      ],
    });

    await expect(
      updateSeedTarget(
        { rpc: fake.rpc },
        { gid: '1111111111111111', patch: { seedRatio: 2 } },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'SEED_TARGET_CONFLICT',
    });
    expect(fake.forcePause).not.toHaveBeenCalled();
    expect(fake.changeOption).not.toHaveBeenCalled();
  });

  it('非 BT 任务更新做种目标映射为 400', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '2222222222222222',
          status: 'active',
          files: [{ path: '/downloads/http.bin' }],
        },
      ],
    });

    await expect(
      updateSeedTarget(
        { rpc: fake.rpc },
        { gid: '2222222222222222', patch: { seedTime: 30 } },
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_SEED_TARGET',
    });
  });
});
