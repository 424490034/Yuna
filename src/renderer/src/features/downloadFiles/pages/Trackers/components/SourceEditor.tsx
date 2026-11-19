import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { Modal } from 'antd';
import { Plus, Trash2 } from 'lucide-react';
import {
  DownloaderCheckbox,
  DownloaderInput,
} from '../../../components/ui/Form';
import { DownloaderButton as Button } from '../../../components/ui/Button';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import type { TrackerSource } from '../../../../../../../main/utils/aria2/tracker/types';
import {
  AddRow,
  MutedText,
  RemoveConfirmText,
  SourceActions,
  SourceEditorBox,
  SourceLabel,
  SourceRow,
} from './styles';

/** 来源编辑器属性 */
export interface TrackerSourceEditorProps {
  /** 当前来源 */
  sources: TrackerSource[];
  /** 内置来源目录 */
  catalog: TrackerSource[];
  /** 是否禁用 */
  disabled?: boolean;
  /** 保存回调 */
  onChange: (sources: TrackerSource[]) => void | Promise<void>;
}

/**
 * Tracker 来源编辑器
 * 支持内置来源开关与自定义 URL 添加
 * @param props 编辑器属性
 * @returns 编辑器元素
 */
export const TrackerSourceEditor: React.FC<TrackerSourceEditorProps> = ({
  sources,
  catalog,
  disabled = false,
  onChange,
}: TrackerSourceEditorProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const container = containerId ? document.getElementById(containerId) : null;
  const [newUrl, setNewUrl] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<TrackerSource | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const merged = useMemo(() => {
    const map = new Map<string, TrackerSource>();
    for (const source of catalog) {
      map.set(source.url, source);
    }
    for (const source of sources) {
      const existing = map.get(source.url);
      map.set(source.url, existing ? { ...existing, ...source } : source);
    }
    return [...map.values()];
  }, [catalog, sources]);

  // 切换来源启用状态
  const toggle = useCallback(
    (url: string, enabled: boolean) => {
      onChange(
        merged.map((source) =>
          source.url === url ? { ...source, enabled } : source,
        ),
      );
    },
    [merged, onChange],
  );

  // 添加自定义来源
  const handleAdd = useCallback(() => {
    const value = newUrl.trim();
    if (!/^https?:\/\//i.test(value)) {
      setInvalid(true);
      return;
    }
    if (merged.some((source) => source.url === value)) {
      onChange(
        merged.map((source) =>
          source.url === value ? { ...source, enabled: true } : source,
        ),
      );
      setNewUrl('');
      setInvalid(false);
      return;
    }
    onChange([
      ...merged,
      {
        id: `custom-${merged.length}-${value.length}`,
        label: value,
        url: value,
        builtin: false,
        enabled: true,
        cdn: value.includes('cdn.jsdelivr.net'),
      },
    ]);
    setNewUrl('');
    setInvalid(false);
  }, [merged, newUrl, onChange]);

  // 请求删除自定义来源
  const requestDelete = useCallback(
    (source: TrackerSource) => {
      if (source.builtin !== false || disabled) {
        return;
      }
      setPendingDelete(source);
    },
    [disabled],
  );

  // 确认删除并保存
  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) {
      return;
    }
    setDeleting(true);
    try {
      await onChange(
        merged.filter((source) => source.url !== pendingDelete.url),
      );
      setPendingDelete(null);
    } catch {
      // info 保存失败时保留原列表
    } finally {
      setDeleting(false);
    }
  }, [merged, onChange, pendingDelete]);

  // 取消删除
  const cancelDelete = useCallback(() => {
    if (deleting) {
      return;
    }
    setPendingDelete(null);
  }, [deleting]);

  return (
    <>
      <SourceEditorBox>
        {merged.map((source) => (
          <SourceRow key={source.url}>
            <DownloaderCheckbox
              ariaLabel={source.label}
              checked={source.enabled}
              disabled={disabled}
              onChange={(event) => toggle(source.url, event.target.checked)}
            />
            <SourceLabel title={source.url}>{source.label}</SourceLabel>
            <SourceActions>
              {source.cdn ? <MutedText>CDN</MutedText> : null}
              {source.builtin === false ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('Remove custom source')}
                  title={t('Remove custom source')}
                  disabled={disabled || deleting}
                  onClick={() => requestDelete(source)}
                >
                  <Trash2 size={14} />
                </Button>
              ) : null}
            </SourceActions>
          </SourceRow>
        ))}
      </SourceEditorBox>
      <AddRow>
        <DownloaderInput
          value={newUrl}
          invalid={invalid}
          disabled={disabled}
          placeholder="https://example.com/trackers.txt"
          onChange={(event) => {
            setNewUrl(event.target.value);
            setInvalid(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              handleAdd();
            }
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={handleAdd}
        >
          <Plus />
          {t('Add')}
        </Button>
      </AddRow>
      {invalid ? (
        <MutedText>{t('Enter a valid HTTP(S) source address')}</MutedText>
      ) : null}
      <Modal
        open={pendingDelete !== null}
        title={t('Remove custom source')}
        okText={t('Remove')}
        cancelText={t('Cancel')}
        confirmLoading={deleting}
        okButtonProps={{ danger: true, loading: deleting }}
        cancelButtonProps={{ disabled: deleting }}
        closable={!deleting}
        mask={{ closable: !deleting }}
        centered
        destroyOnHidden
        className="dl-confirm-modal"
        getContainer={container ?? false}
        onOk={() => void confirmDelete()}
        onCancel={cancelDelete}
      >
        <RemoveConfirmText>
          {t('Remove {0} from custom sources?', {
            '0': pendingDelete?.label ?? '',
          })}
        </RemoveConfirmText>
      </Modal>
    </>
  );
};
