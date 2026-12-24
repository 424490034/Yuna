/**
 * 租用实例脚本构造与后台操作测试：参数校验、状态解析、串行执行。
 * @jest-environment node
 */
import {
  installScript,
  downloadScript,
  listModelsScript,
  parseModelFiles,
  parseServerStatus,
  RemoteOps,
  serverStartScript,
  serverStatusScript,
  serverStopScript,
} from '../remoteScripts';
import type { ScriptRunner } from '../remoteSsh';

describe('remoteScripts', () => {
  it('构造脚本包含关键步骤并校验参数', () => {
    expect(installScript()).toContain('git clone');
    expect(installScript()).toContain('cmake');
    const dl = downloadScript('ggml-org/models', 'ggml-org__models');
    expect(dl).toContain('hf download');
    expect(dl).toContain('$HOME/models/ggml-org__models');
    expect(dl).toContain('--include');
    expect(() => downloadScript('bad..repo', 'x')).toThrow(/repo id/);
    expect(listModelsScript()).toContain('-name');
    expect(parseModelFiles('/root/models/a/mistral.gguf\t123\tmistral.gguf\njunk')).toEqual([
      { path: '/root/models/a/mistral.gguf', size: 123, name: 'mistral.gguf' },
    ]);
    const start = serverStartScript({
      modelPath: '/data/models/m.gguf',
      name: 'srv5',
      port: 8080,
      ctxSize: 8192,
    });
    expect(start).toContain("'/data/models/m.gguf'");
    expect(start).toContain('--port 8080');
    expect(start).toContain('--ctx-size 8192');
    expect(() => serverStartScript({ modelPath: 'bad path', name: 'x', port: 8080 })).toThrow(
      /absolute path/,
    );
    expect(() => serverStartScript({ modelPath: '/a', name: 'a b', port: 8080 })).toThrow(/service name/);
    expect(() => serverStartScript({ modelPath: '/a', name: 'ok', port: 80 })).toThrow(/port/);
    const withMm = serverStartScript({
      modelPath: '/models/vl.gguf',
      mmprojPath: '/models/mmproj-f16.gguf',
      name: 'srv1',
      port: 8080,
    });
    expect(withMm).toMatch(/--mmproj\s+'?\/models\/mmproj-f16\.gguf'?/);
    expect(serverStartScript({ modelPath: '/models/vl.gguf', name: 'srv1', port: 8080 })).not.toContain('--mmproj');
    expect(serverStatusScript('srv5', 8080)).toContain('HEALTH_OK');
    expect(serverStopScript('srv5')).toContain('rm -f');
  });

  it('解析查询输出', () => {
    expect(parseServerStatus('RUNNING 4242\nHEALTH_OK\nline a\nline b')).toEqual({
      running: true,
      pid: 4242,
      healthy: true,
      log: 'line a\nline b',
    });
    expect(parseServerStatus('STOPPED\nHEALTH_NO')).toEqual({
      running: false,
      pid: null,
      healthy: false,
      log: '',
    });
  });

  it('RemoteOps 运行中拒绝新操作并收集输出行', async () => {
    let release: () => void = () => undefined;
    const runner: ScriptRunner = {
      run: async (_id, _script, opts) => {
        opts?.onLine?.('step 1');
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { code: 0, stdout: '', stderr: '' };
      },
    };
    const ops = new RemoteOps({ runner, now: () => 7 });
    const first = ops.start('install', 5, 'x', 1000);
    expect(first.running).toBe(true);
    const second = ops.start('status', 6, 'y', 1000);
    expect(second.instanceId).toBe(5);
    release();
    for (let i = 0; i < 50 && ops.get().running; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const done = ops.get();
    expect(done.running).toBe(false);
    expect(done.lines).toEqual(['step 1']);
    expect(done.finishedAt).toBe(7);
  });
});
