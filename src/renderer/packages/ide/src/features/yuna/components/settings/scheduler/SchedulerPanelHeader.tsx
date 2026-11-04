/**
 * SchedulerPanelHeader — 自主任务面板头部（说明 + 刷新/新建）
 */

import { Button } from 'antd';
import { useI18n } from '../../../i18n';

/** 头部属性 */
export interface SchedulerPanelHeaderProps {
  /** 列表加载中 */
  loading: boolean;
  /** 刷新列表 */
  onRefresh: () => void;
  /** 新建任务 */
  onCreate: () => void;
}

/** 自主任务面板头部 */
export function SchedulerPanelHeader({
  loading,
  onRefresh,
  onCreate,
}: SchedulerPanelHeaderProps) {
  const { t } = useI18n();
  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-row">
        <div>
          <div className="ref-settings-agent-card-title">
            {t('settings.title.scheduler')}
          </div>
          <p className="ref-settings-agent-card-desc">
            {t('settings.scheduler.desc')}
          </p>
        </div>
        <div className="ref-scheduler-actions">
          <Button
            autoInsertSpace={false}
            onClick={onRefresh}
            loading={loading}
          >
            {t('settings.scheduler.refresh')}
          </Button>
          <Button type="primary" autoInsertSpace={false} onClick={onCreate}>
            {t('settings.scheduler.create')}
          </Button>
        </div>
      </div>
    </div>
  );
}
