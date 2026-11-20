/**
 * OVNFS 任务级服务分配测试
 *
 * 覆盖首选服务复用隔离、并发上限、重复预留与释放回收。
 */
import { createOvnfsTaskServiceCore } from '../ovnfsTaskServiceCore';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';

describe('ovnfsTaskServiceCore', () => {
  it('共享首选服务只绑定一个任务，其余任务改用独立实例', () => {
    // 工厂创建次数
    let created = 0;
    // 任务级服务分配器
    const core = createOvnfsTaskServiceCore({
      maxOvnfsTasks: 4,
      factory: () => {
        created += 1;
        return createOvnfsWorkspaceService();
      },
    });
    // 调用方提供的共享服务
    const shared = createOvnfsWorkspaceService();
    // 首个任务预留结果
    const first = core.reserve({ taskId: 'a-1', preferred: shared });
    // 第二个任务预留结果
    const second = core.reserve({ taskId: 'a-2', preferred: shared });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.service).toBe(shared);
    expect(second.service).not.toBe(shared);
    expect(created).toBe(1);
    expect(core.count()).toBe(2);
  });

  it('重复任务标识在预留阶段被拒绝', () => {
    // 任务级服务分配器
    const core = createOvnfsTaskServiceCore({ maxOvnfsTasks: 4 });
    // 首次预留结果
    const first = core.reserve({ taskId: 'dup-1' });
    // 重复预留结果
    const duplicate = core.reserve({ taskId: 'dup-1' });
    expect(first.ok).toBe(true);
    expect(duplicate.ok).toBe(false);
    if (duplicate.ok) return;
    expect(duplicate.code).toBe('duplicate_task');
    expect(core.count()).toBe(1);
  });

  it('达到并发上限后拒绝，释放槽位后可重新预留', () => {
    // 任务级服务分配器
    const core = createOvnfsTaskServiceCore({ maxOvnfsTasks: 1 });
    // 首个任务预留结果
    const first = core.reserve({ taskId: 'max-1' });
    // 超限预留结果
    const rejected = core.reserve({ taskId: 'max-2' });
    expect(first.ok).toBe(true);
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.code).toBe('max_ovnfs_tasks');
    core.commit('max-1');
    core.release('max-1');
    expect(core.count()).toBe(0);
    expect(core.reserve({ taskId: 'max-2' }).ok).toBe(true);
  });

  it('取消预留后释放绑定的首选服务', () => {
    // 任务级服务分配器
    const core = createOvnfsTaskServiceCore({ maxOvnfsTasks: 2 });
    // 调用方提供的首选服务
    const preferred = createOvnfsWorkspaceService();
    expect(core.reserve({ taskId: 'cancel-1', preferred }).ok).toBe(true);
    core.cancel('cancel-1');
    expect(core.count()).toBe(0);
    // 取消后同一服务可再次绑定到新任务
    const again = core.reserve({ taskId: 'cancel-2', preferred });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.service).toBe(preferred);
  });
});
