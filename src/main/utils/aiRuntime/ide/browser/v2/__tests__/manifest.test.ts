/**
 * @jest-environment node
 */
// info Browser Relay v2 清单测试：side panel 清单校验、旧 popup 识别与迁移提示

import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  buildLegacyPopupMigrationNotice,
  isLegacyPopupManifest,
  stampRelayManifest,
  validateRelayManifest,
} from '../manifest';

/** 读取资源中的 v2 清单 */
function readSidePanelManifest(): unknown {
  const manifestPath = path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    'resources',
    'browser-relay',
    'extension',
    'manifest.json',
  );
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown;
}

describe('Browser Relay v2 清单', () => {
  it('side panel 清单校验通过', () => {
    const validation = validateRelayManifest(readSidePanelManifest());
    expect(validation.valid).toBe(true);
    expect(validation.sidePanel).toBe(true);
    expect(validation.legacyPopup).toBe(false);
    expect(validation.errors).toEqual([]);
    expect(validation.sidePanelPath).toBe('panel.html');
    expect(validation.backgroundPath).toBe('background.js');
  });

  it('旧 popup 清单被识别并给出错误', () => {
    const legacy = {
      manifest_version: 3,
      name: '旧扩展',
      version: '1',
      permissions: ['tabs'],
      background: { service_worker: 'background.js' },
      action: { default_popup: 'popup.html' },
    };
    const validation = validateRelayManifest(legacy);
    expect(validation.valid).toBe(false);
    expect(validation.legacyPopup).toBe(true);
    expect(validation.errors.join('\n')).toMatch(/旧 popup|side_panel/);
    expect(isLegacyPopupManifest(legacy)).toBe(true);
  });

  it('写入版本展示信息但保留原 version', () => {
    const stamped = stampRelayManifest(readSidePanelManifest(), '19.1.0');
    expect(stamped.version_name).toBe('19.1.0');
    expect(stamped.version).toBe('2.0.0');
  });

  it('迁移提示仅在弹出式与侧边栏扩展共存时触发', () => {
    const none = buildLegacyPopupMigrationNotice({
      legacyPopupInstalled: false,
      sidePanelInstalled: false,
    });
    expect(none.required).toBe(false);

    const onlyLegacy = buildLegacyPopupMigrationNotice({
      legacyPopupInstalled: true,
      sidePanelInstalled: false,
      legacyDir: 'old',
      targetDir: 'new',
    });
    expect(onlyLegacy.required).toBe(false);
    expect(onlyLegacy.level).toBe('none');
    expect(onlyLegacy.legacyDir).toBe('old');

    const coexisting = buildLegacyPopupMigrationNotice({
      legacyPopupInstalled: true,
      sidePanelInstalled: true,
    });
    expect(coexisting.required).toBe(true);
    expect(coexisting.level).toBe('warning');
    expect(coexisting.steps.length).toBeGreaterThan(0);
  });
});
