import { t } from '../../../../i18n';
import {
  buildConfirmContent,
  buildConfirmTitle,
  buildRemoveRequest,
} from '../confirmDialogs';
import type { ConfirmRequest } from '../../hooks/downloadsPageTypes';

describe('下载页确认文案', () => {
  it('停止做种确认包含数量与文件保留范围', () => {
    const request: ConfirmRequest = {
      kind: 'stop-seeding',
      gids: ['gid-1', 'gid-2'],
    };

    expect(buildConfirmTitle(request)).toBe(t('Stop seeding'));
    expect(buildConfirmContent(request, 0)).toBe(
      t(
        'Stop seeding {0} selected task(s)? Task records and downloaded files will be kept.',
        { '0': 2 },
      ),
    );
  });

  it('清理记录确认说明不删除文件且不受当前筛选限制', () => {
    expect(buildConfirmContent({ kind: 'purge' }, 3)).toBe(
      t(
        '{0} completed, failed, and removed task records will be cleared. Downloaded files will be kept. Current filters do not limit this action. This cannot be undone.',
        { '0': 3 },
      ),
    );
  });

  it('停止做种不生成移除任务状态', () => {
    expect(
      buildRemoveRequest({ kind: 'stop-seeding', gids: ['gid-1'] }, []),
    ).toBeNull();
  });
});
