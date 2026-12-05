/** @jest-environment node */

import { createPythonWorker } from '../pythonWorkerCore';
import type { PythonSpawn } from '../pythonWorkerCore';
import type { ProbeChild, ProbeSpawn } from '../evalProbeCore';
import { createKillDeps, FakePythonChild } from './helpers/fakeProcessChildren';

// 构造探针即成功的启动函数
function readyProbeSpawn(child: FakePythonChild): ProbeSpawn {
  return () => {
    queueMicrotask(() => child.emitExit(0, null));
    return child as unknown as ProbeChild;
  };
}

// 构造真实工作进程启动函数
function workerSpawn(child: FakePythonChild, onStart?: () => void): PythonSpawn {
  return () => {
    queueMicrotask(() => {
      child.emitSpawn();
      onStart?.();
    });
    return child as unknown as ReturnType<PythonSpawn>;
  };
}

describe('pythonWorkerCore 就绪握手', () => {
  it('收到首个 ready 帧后返回可用连接', async () => {
    const probeChild = new FakePythonChild(101);
    const workerChild = new FakePythonChild(202);
    const connection = await createPythonWorker({
      interpreterCandidates: ['python'],
      probeSpawn: readyProbeSpawn(probeChild),
      spawnProcess: workerSpawn(workerChild, () => {
        setTimeout(() => workerChild.emitReady(), 5);
      }),
      readyTimeoutMs: 1000,
      killDeps: createKillDeps(),
    });

    expect(connection.isAlive()).toBe(true);
    connection.terminate();
  });

  it('首个 ready 帧超时后终止进程树并报错', async () => {
    const probeChild = new FakePythonChild(111);
    const workerChild = new FakePythonChild(222);
    const groups: number[] = [];
    const deps = createKillDeps({
      killGroup: (pid) => {
        groups.push(pid);
      },
    });

    await expect(
      createPythonWorker({
        interpreterCandidates: ['python'],
        probeSpawn: readyProbeSpawn(probeChild),
        spawnProcess: workerSpawn(workerChild),
        readyTimeoutMs: 30,
        killDeps: deps,
      }),
    ).rejects.toThrow('就绪超时');

    expect(groups).toContain(222);
  });

  it('工作进程启动前探针失败时不启动真实进程', async () => {
    const workerChild = new FakePythonChild(303);
    let workerStarted = false;
    const failingProbe: ProbeSpawn = () => {
      const child = new FakePythonChild(112);
      queueMicrotask(() => {
        const error = new Error('spawn python ENOENT') as Error & { code?: string };
        error.code = 'ENOENT';
        child.emitError(error);
      });
      return child as unknown as ProbeChild;
    };

    await expect(
      createPythonWorker({
        interpreterCandidates: ['missing'],
        probeSpawn: failingProbe,
        spawnProcess: () => {
          workerStarted = true;
          return workerChild as unknown as ReturnType<PythonSpawn>;
        },
        readyTimeoutMs: 100,
        killDeps: createKillDeps(),
      }),
    ).rejects.toThrow('未找到可用的 Python 解释器');

    expect(workerStarted).toBe(false);
  });
});
