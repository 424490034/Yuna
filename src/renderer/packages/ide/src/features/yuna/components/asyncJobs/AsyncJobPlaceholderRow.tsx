/** AsyncJobPlaceholderRow — 父代理已结束的暗占位行（承载其子任务）。 */

import { useI18n } from '../../i18n/I18nContext';
import { asyncJobTreeGuide, type AsyncJobTreeRow } from '../../utils/asyncJobTree';

/** 暗占位行属性 */
export interface AsyncJobPlaceholderRowProps {
  /** 任务树行（仅使用层级与代理 id） */
  treeRow: AsyncJobTreeRow;
}

/** 父代理已结束的暗占位行 */
export function AsyncJobPlaceholderRow({ treeRow }: AsyncJobPlaceholderRowProps) {
  const { t } = useI18n();
  const guide = asyncJobTreeGuide(treeRow);
  return (
    <div className="ref-async-job-row ref-async-job-row--placeholder" data-placeholder="true">
      <div className="ref-async-job-row-head">
        <span className="ref-async-job-head-main">
          {guide ? (
            <span className="ref-async-job-tree-guide" aria-hidden="true">
              {guide}
            </span>
          ) : null}
          <span className="ref-async-job-type">{t('agent.asyncJobs.typeTask')}</span>
          <span className="ref-async-job-title" title={treeRow.agentId}>
            {treeRow.agentId ?? ''} · {t('agent.asyncJobs.parentEnded')}
          </span>
        </span>
      </div>
    </div>
  );
}

export default AsyncJobPlaceholderRow;
