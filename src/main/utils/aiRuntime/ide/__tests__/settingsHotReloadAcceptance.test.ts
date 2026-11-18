/**
 * @jest-environment node
 */
/**
 * 设置热重载验收（R9）
 *
 * 使用真实设置文件与注入调度器验证变更合并、revision 递增与加载失败保留旧快照。
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { createSettingsHotReloadCore } from '../settings/settingsHotReloadCore';
import type { SettingsFileLayers } from '../settings/settingsScopeTypes';

/** 手动调度器：测试内显式触发合并窗口 */
function createManualScheduler() {
  const tasks: Array<() => void> = [];
  return {
    scheduler: {
      schedule: (callback: () => void) => {
        tasks.push(callback);
        return tasks.length - 1;
      },
      cancel: (handle: unknown) => {
        const index = typeof handle === 'number' ? handle : -1;
        if (index >= 0) {
          tasks[index] = () => undefined;
        }
      },
    },
    flush: () => {
      const pending = tasks.splice(0);
      for (const task of pending) {
        task();
      }
    },
  };
}

/** 从设置文件构造分层快照 */
function layersFrom(user: Record<string, unknown>): SettingsFileLayers {
  return { user, project: {}, scopes: [] };
}

/** 读取设置文件为分层快照 */
async function loadLayers(file: string): Promise<SettingsFileLayers> {
  return layersFrom(JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown>);
}

describe('R9 设置热重载', () => {
  it('文件变更合并提交递增 revision，失败保留上一份快照', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-r9-settings-'));
    const settingsFile = path.join(root, 'settings.json');
    await fs.writeFile(settingsFile, JSON.stringify({ theme: 'dark' }), 'utf8');
    const manual = createManualScheduler();
    const loaded: SettingsFileLayers[] = [];
    const reload = createSettingsHotReloadCore({
      load: () => loadLayers(settingsFile),
      debounceMs: 10,
      scheduler: manual.scheduler,
    });
    const unsubscribe = reload.subscribe((snapshot) => loaded.push(snapshot.layers));
    try {
      reload.notifyChanged();
      reload.notifyChanged();
      manual.flush();
      await reload.reloadNow();
      expect(reload.revision()).toBe(1);
      expect(reload.current()?.layers.user).toEqual({ theme: 'dark' });

      await fs.writeFile(settingsFile, JSON.stringify({ theme: 'light' }), 'utf8');
      reload.notifyChanged();
      manual.flush();
      await reload.reloadNow();
      expect(reload.revision()).toBe(2);
      expect(reload.current()?.layers.user).toEqual({ theme: 'light' });
      expect(loaded).toHaveLength(2);

      await fs.writeFile(settingsFile, '{ broken', 'utf8');
      const errors: unknown[] = [];
      const failed = createSettingsHotReloadCore({
        load: () => loadLayers(settingsFile),
        debounceMs: 10,
        scheduler: manual.scheduler,
        onError: (error) => errors.push(error),
      });
      failed.subscribe(() => undefined);
      failed.notifyChanged();
      manual.flush();
      await failed.reloadNow();
      expect(failed.revision()).toBe(0);
      expect(failed.current()).toBeUndefined();
      expect(errors).toHaveLength(1);
    } finally {
      unsubscribe();
      reload.dispose();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
