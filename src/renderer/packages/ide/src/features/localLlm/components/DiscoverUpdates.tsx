/**
 * 模型发现窗口的更新检查区：检查按钮与逐仓结果列表。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { DownloadOutlined, SyncOutlined } from '@ant-design/icons';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE, type LocalLlmModelUpdateNotice } from '../../../../../../../shared/localLlm/contracts';
import { updateStateLabel } from './discoverHelpers';
import { UpdatesBox, UpdatesAction, UpdateRow } from './discoverDialogStyled';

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
  return (
    <>
      <UpdatesAction>
        <Button
          type="text"
          size="small"
          icon={<SyncOutlined />}
          title="检查已下载模型更新"
          aria-label="检查已下载模型更新"
          loading={props.updatesLoading}
          disabled={props.updatesLoading}
          onClick={props.onCheck}
        />
      </UpdatesAction>
      {props.updatesFailed ? (
        <UpdatesBox>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</UpdatesBox>
      ) : props.updateNotices ? (
        <UpdatesBox aria-label="模型更新检查结果">
          {props.updateNotices.length === 0
            ? '没有已下载的 Hugging Face 模型来源记录。'
            : props.updateNotices.map((notice) => (
                <UpdateRow key={`${notice.repoId}/${notice.fileName}`}>
                  <span>
                    {notice.repoId} · {notice.fileName} · {updateStateLabel(notice.state)}
                  </span>
                  {notice.state === 'update' ? (
                    <Button
                      type="text"
                      size="small"
                      icon={<DownloadOutlined />}
                      title="下载更新并替换旧文件"
                      aria-label={`下载更新 ${notice.fileName}`}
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
