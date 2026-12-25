/**
 * 模型发现窗口的更新检查区：检查按钮与逐仓结果列表。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { DownloadOutlined, SyncOutlined } from '@ant-design/icons';
import type { LocalLlmModelUpdateNotice } from '../../../../../../../shared/localLlm/contracts';
import { updateStateLabel } from './discoverHelpers';
import { UpdatesBox, UpdatesAction, UpdateRow } from './discoverDialogStyled';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 更新检查区属性
interface DiscoverUpdatesProps {
  updatesLoading: boolean;
  updatesFailed: boolean;
  updateNotices: LocalLlmModelUpdateNotice[] | null;
  downloadActive: boolean;
  downloadNoticeKey: string | null;
  onCheck: () => void;
  onApply: (notice: LocalLlmModelUpdateNotice) => void;
}

// 更新检查区
export function DiscoverUpdates(props: DiscoverUpdatesProps): ReactElement {
  // 界面翻译函数
  const t = useLocalLlmT();

  return (
    <>
      <UpdatesAction>
        <Button
          type="text"
          size="small"
          icon={<SyncOutlined />}
          title={t('llm.检查已下载模型更新')}
          aria-label={t('llm.检查已下载模型更新')}
          loading={props.updatesLoading}
          disabled={props.updatesLoading}
          onClick={props.onCheck}
        />
      </UpdatesAction>
      {props.updatesFailed ? (
        <UpdatesBox>{t('llm.此功能为增值功能，请联系开发者开通或获取支持。')}</UpdatesBox>
      ) : props.updateNotices ? (
        <UpdatesBox aria-label={t('llm.模型更新检查结果')}>
          {props.updateNotices.length === 0
            ? t('llm.没有已下载的 Hugging Face 模型来源记录。')
            : props.updateNotices.map((notice) => (
                <UpdateRow key={`${notice.repoId}/${notice.fileName}`}>
                  <span>
                    {notice.repoId} · {notice.fileName} · {updateStateLabel(notice.state, t)}
                  </span>
                  {notice.state === 'update' ? (
                    <Button
                      type="text"
                      size="small"
                      icon={<DownloadOutlined />}
                      title={t('llm.下载更新并替换旧文件')}
                      aria-label={t('llm.下载更新 {{p0}}', { p0: notice.fileName })}
                      loading={props.downloadActive && props.downloadNoticeKey === `${notice.repoId}/${notice.fileName}`}
                      disabled={props.downloadActive && props.downloadNoticeKey !== `${notice.repoId}/${notice.fileName}`}
                      onClick={() => props.onApply(notice)}
                    />
                  ) : null}
                </UpdateRow>
              ))}
        </UpdatesBox>
      ) : null}
    </>
  );
}
