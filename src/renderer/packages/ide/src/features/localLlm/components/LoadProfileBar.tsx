/**
 * 模型加载参数档位选择栏：预设切换、另存为档位、删除档位。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm, Select } from 'antd';
import { DeleteOutlined, SaveOutlined } from '@ant-design/icons';
import type { LoadPresetFormState } from '../utils/loadPresetTypes';
import {
  deleteLoadProfile,
  readLoadProfiles,
  saveLoadProfile,
  type LoadProfile,
} from '../utils/loadProfileStore';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import {
  ProfileBarWrap,
  ProfileRow,
  ProfileSaveRow,
} from './profileBarStyled';

// 属性
interface LoadProfileBarProps {
  // 模型 ID
  modelId: string;
  // 当前表单
  form: LoadPresetFormState;
  // 应用参数补丁
  onApply: (patch: Partial<LoadPresetFormState>) => void;
}

// 参数档位栏
export function LoadProfileBar({ modelId, form, onApply }: LoadProfileBarProps): ReactElement {
  const t = useLocalLlmT();
  // 当前模型档位列表
  const [profiles, setProfiles] = useState<LoadProfile[]>(() => readLoadProfiles(modelId));
  // 当前选中档位 ID
  const [selectedId, setSelectedId] = useState<string>('');
  // 新档位名称
  const [nameDraft, setNameDraft] = useState('');
  // 保存错误文案
  const [hint, setHint] = useState<string | null>(null);

  // 模型切换时重新载入档位并清空选中态
  useEffect(() => {
    setProfiles(readLoadProfiles(modelId));
    setSelectedId('');
    setNameDraft('');
    setHint(null);
  }, [modelId]);

  // 选择档位并套用其参数
  const handleSelect = useCallback(
    (id: string) => {
      setSelectedId(id);
      if (!id) {
        return;
      }
      const target = profiles.find((item) => item.id === id);
      if (target) {
        onApply(target.values);
        setHint(t('llm.已载入档位「{{p0}}」', { p0: target.name }));
      }
    },
    [onApply, profiles, t],
  );

  // 另存为当前档位
  const handleSave = useCallback(() => {
    try {
      const next = saveLoadProfile(modelId, nameDraft, form);
      setProfiles(next);
      const saved = next.find((item) => item.name === nameDraft.trim());
      setSelectedId(saved?.id ?? '');
      setNameDraft('');
      setHint(t('llm.档位已保存，下次可直接选用'));
    } catch {
      setHint(t('llm.保存失败：名称不能为空，且单个模型最多 16 个档位'));
    }
  }, [form, modelId, nameDraft, t]);

  // 删除选中档位
  const handleDelete = useCallback(() => {
    if (!selectedId) {
      return;
    }
    setProfiles(deleteLoadProfile(modelId, selectedId));
    setSelectedId('');
    setHint(t('llm.档位已删除'));
  }, [modelId, selectedId, t]);

  return (
    <ProfileBarWrap>
      <ProfileRow>
        <Select
          size="small"
          value={selectedId}
          placeholder={t('llm.参数档位')}
          options={[
            { value: '', label: t('llm.选择启动档位…') },
            ...profiles.map((item) => ({ value: item.id, label: item.name })),
          ]}
          onSelect={(value: string) => handleSelect(value)}
        />
        <Popconfirm
          title={t('llm.删除这个参数档位？')}
          okText={t('llm.删除')}
          cancelText={t('llm.取消')}
          onConfirm={handleDelete}
        >
          <Button
            size="small"
            icon={<DeleteOutlined />}
            title={t('llm.删除当前档位')}
            aria-label={t('llm.删除当前档位')}
            disabled={!selectedId}
          />
        </Popconfirm>
      </ProfileRow>
      <ProfileSaveRow>
        <Input
          size="small"
          value={nameDraft}
          placeholder={t('llm.档位名，如 长文 8K / 纯 GPU')}
          maxLength={24}
          onChange={(event) => setNameDraft(event.target.value)}
          onPressEnter={() => {
            if (nameDraft.trim()) {
              handleSave();
            }
          }}
        />
        <Button
          size="small"
          icon={<SaveOutlined />}
          disabled={!nameDraft.trim()}
          onClick={handleSave}
        >
          {t('llm.另存为')}
        </Button>
      </ProfileSaveRow>
      {hint ? <span className="profile-hint">{hint}</span> : null}
    </ProfileBarWrap>
  );
}
