/**
 * @jest-environment node
 */
// info cordis webServer origin 持有器单测：官方 listenedPort 与旧版 port 两态就绪。
// info 写目标隔离：settle 成功会按 dsh-pet standalone 契约写端点发现文件，默认 DSH_HOME
// info 指向真实 ~/.dsh 会污染宿主机；用例级重定向到 jest 临时目录。
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  clearDshPetRuntimeState,
  getCordisWebServerOrigin,
  settleCordisWebServerOrigin,
  setCordisWebServerOrigin,
} from '../cordisWebServerOrigin';

/** 用例级 DSH_HOME 备份（用例开始前原值，结束还原） */
let dshHomeBackup: string | undefined;

/** 用例级临时 DSH_HOME 目录 */
let tempDshHome: string;

beforeEach(() => {
  // info 重定向 DSH_HOME 到一次性临时目录，settle 的端点发现文件写入不落真实 ~/.dsh
  dshHomeBackup = process.env.DSH_HOME;
  tempDshHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-home-test-'));
  process.env.DSH_HOME = tempDshHome;
});

afterEach(() => {
  setCordisWebServerOrigin(null);
  if (dshHomeBackup === undefined) {
    delete process.env.DSH_HOME;
  } else {
    process.env.DSH_HOME = dshHomeBackup;
  }
  fs.rmSync(tempDshHome, { recursive: true, force: true });
});

describe('cordis webServer origin settle', () => {
  it('官方 dsh-host-webserver 的 listenedPort 命名就绪后记录 origin 并写端点发现文件', async () => {
    await settleCordisWebServerOrigin({
      webServer: { listenedPort: 41234, getOrigin: () => 'http://127.0.0.1:41234' },
    });
    expect(getCordisWebServerOrigin()).toBe('http://127.0.0.1:41234');
    // info 验证端点发现文件按契约落地（port 保持一致 webServer、pid 保持一致本进程）
    const stateFile = path.join(tempDshHome, 'dsh-pet', 'standalone-runtime.json');
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { port: number; pid: number };
    expect(state.port).toBe(41234);
    expect(state.pid).toBe(process.pid);
  });

  it('runtime 回收时清理本进程写入的端点发现文件', async () => {
    await settleCordisWebServerOrigin({
      webServer: { listenedPort: 41237, getOrigin: () => 'http://127.0.0.1:41237' },
    });
    const stateFile = path.join(tempDshHome, 'dsh-pet', 'standalone-runtime.json');
    expect(fs.existsSync(stateFile)).toBe(true);

    clearDshPetRuntimeState();

    expect(fs.existsSync(stateFile)).toBe(false);
  });

  it('旧版线的 port 命名同样就绪', async () => {
    await settleCordisWebServerOrigin({
      webServer: { port: 41235, getOrigin: () => 'http://127.0.0.1:41235' },
    });
    expect(getCordisWebServerOrigin()).toBe('http://127.0.0.1:41235');
  });

  it('无 getOrigin 的实例不记录（保持 null）', async () => {
    // info 该分支会走满 10s 探测窗：本用例仅验证字段缺失时的最终回落
    await settleCordisWebServerOrigin({ webServer: { listenedPort: 41236 } });
    expect(getCordisWebServerOrigin()).toBeNull();
  }, 15000);
});
