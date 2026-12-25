/**
 * 新建冒险窗口：填写标题、题材、前提、角色、基调、段落长度、选项数、模型与温度。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select, Segmented } from 'antd';
import type { AdventureSetup, AdventureStarter } from '../../../../../../../../shared/localLlm/adventure';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { FieldRow, TwoColumn, StarterRow, Hint } from './newAdventureDialogStyled';

// 新建冒险窗口属性
interface NewAdventureDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 创建冒险
  onCreate: (setup: Partial<AdventureSetup>) => Promise<boolean>;
}

// 新建冒险窗口
export function NewAdventureDialog(props: NewAdventureDialogProps): ReactElement {
  // 界面翻译函数
  const t = useLocalLlmT();
  // 当前界面语言：冒险预设按语言取对应文案
  const { locale } = useI18n();
  // 标题
  const [title, setTitle] = useState('');
  // 题材
  const [genre, setGenre] = useState('');
  // 前提
  const [premise, setPremise] = useState('');
  // 角色
  const [character, setCharacter] = useState('');
  // 基调
  const [tone, setTone] = useState('');
  // 段落长度
  const [length, setLength] = useState<'short' | 'medium' | 'long'>('medium');
  // 选项数
  const [choiceCount, setChoiceCount] = useState(3);
  // 模型
  const [modelId, setModelId] = useState<string | null>(null);
  // 温度
  const [temperature, setTemperature] = useState<number | null>(null);
  // 预设开局
  const [starters, setStarters] = useState<AdventureStarter[]>([]);
  // 可用模型
  const [models, setModels] = useState<{ id: string; name: string; loaded: boolean }[]>([]);
  // 提交中
  const [busy, setBusy] = useState(false);
  // 失败提示
  const [failed, setFailed] = useState(false);

  // 打开时重置表单，并读取本地与已选云端模型
  useEffect(() => {
    if (!props.open) {
      return;
    }
    setTitle('');
    setGenre('');
    setPremise('');
    setCharacter('');
    setTone('');
    setLength('medium');
    setChoiceCount(3);
    setModelId(null);
    setTemperature(null);
    setFailed(false);
    void Promise.all([
      localLlmApi.adventureModels({ includeRemote: true }).catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.providers.flatMap((provider) =>
            provider.models
              .filter((model) => model.selected && model.available)
              .map((model) => ({
                id: model.key,
                name: `${model.displayName}（${provider.name}）`,
                loaded: true,
              })),
          ),
        )
        .catch(() => []),
    ]).then(([local, cloud]) =>
      setModels([...local, ...cloud.filter((item) => !local.some((entry) => entry.id === item.id))]),
    );
  }, [props.open]);

  // 语言切换时重新读取对应语言的预设开局
  useEffect(() => {
    if (!props.open) return;
    void localLlmApi
      .adventureStarters(locale)
      .then(setStarters)
      .catch(() => undefined);
  }, [locale, props.open]);

  // 套用预设开局
  const applyStarter = useCallback((starter: AdventureStarter) => {
    setTitle(starter.title);
    setGenre(starter.genre);
    setPremise(starter.premise);
    setCharacter(starter.character);
    setTone(starter.tone);
  }, []);

  // 提交
  const handleStart = useCallback(async () => {
    if (busy || !title.trim() || !premise.trim()) {
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const ok = await props.onCreate({
        title: title.trim(),
        genre: genre.trim(),
        premise: premise.trim(),
        character: character.trim(),
        tone: tone.trim(),
        length,
        choiceCount,
        modelId,
        temperature,
      });
      if (ok) {
        props.onClose();
      } else {
        setFailed(true);
      }
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    character,
    choiceCount,
    genre,
    length,
    modelId,
    premise,
    props,
    temperature,
    title,
    tone,
  ]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.新建冒险')}
      footer={null}
      width={680}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {starters.length > 0 ? (
        <>
          <Hint>{t('llm.预设开局（点击填入表单，可再修改）')}</Hint>
          <StarterRow>
            {starters.map((starter) => (
              <Button
                key={starter.id}
                size="small"
                disabled={busy}
                onClick={() => applyStarter(starter)}
              >
                {starter.title}
              </Button>
            ))}
          </StarterRow>
        </>
      ) : null}
      <TwoColumn>
        <FieldRow>
          <span>{t('llm.标题')}</span>
          <Input value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
        </FieldRow>
        <FieldRow>
          <span>{t('llm.题材')}</span>
          <Input
            value={genre}
            placeholder={t('llm.Fantasy、noir mystery…')}
            disabled={busy}
            onChange={(event) => setGenre(event.target.value)}
          />
        </FieldRow>
      </TwoColumn>
      <FieldRow>
        <span>{t('llm.前提（必填）')}</span>
        <Input.TextArea
          rows={3}
          value={premise}
          placeholder={t('llm.故事讲什么、从哪里开始')}
          disabled={busy}
          onChange={(event) => setPremise(event.target.value)}
        />
      </FieldRow>
      <TwoColumn>
        <FieldRow>
          <span>{t('llm.你的角色（可选）')}</span>
          <Input
            value={character}
            disabled={busy}
            onChange={(event) => setCharacter(event.target.value)}
          />
        </FieldRow>
        <FieldRow>
          <span>{t('llm.基调（可选）')}</span>
          <Input
            value={tone}
            placeholder={t('llm.轻松幽默、阴郁、温馨…')}
            disabled={busy}
            onChange={(event) => setTone(event.target.value)}
          />
        </FieldRow>
      </TwoColumn>
      <TwoColumn>
        <FieldRow>
          <span>{t('llm.段落长度')}</span>
          <Segmented
            value={length}
            disabled={busy}
            options={[
              { value: 'short', label: t('llm.短') },
              { value: 'medium', label: t('llm.中') },
              { value: 'long', label: t('llm.长') },
            ]}
            onChange={(value) => setLength(value as 'short' | 'medium' | 'long')}
          />
        </FieldRow>
        <FieldRow>
          <span>{t('llm.每段选项数')}</span>
          <Segmented
            value={choiceCount}
            disabled={busy}
            options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))}
            onChange={(value) => setChoiceCount(Number(value))}
          />
        </FieldRow>
      </TwoColumn>
      <TwoColumn>
        <FieldRow>
          <span>{t('llm.模型')}</span>
          <Select
            value={modelId ?? ''}
            disabled={busy}
            options={[
              { value: '', label: t('llm.使用当前已加载的模型') },
              ...models.map((item) => ({
                value: item.id,
                label: `${item.name}${item.loaded ? t('llm.（已加载）') : ''}`,
              })),
            ]}
            onChange={(value: string) => setModelId(value || null)}
          />
        </FieldRow>
        <FieldRow>
          <span>{t('llm.温度（可选）')}</span>
          <InputNumber
            value={temperature}
            min={0}
            max={2}
            step={0.1}
            disabled={busy}
            onChange={(value) => setTemperature(typeof value === 'number' ? value : null)}
          />
        </FieldRow>
      </TwoColumn>
      {failed ? <Hint>{t('llm.无法创建冒险，请稍后重试。')}</Hint> : null}
      <Button
        type="primary"
        loading={busy}
        disabled={busy || !title.trim() || !premise.trim()}
        onClick={() => {
          void handleStart();
        }}
      >
        {t('llm.开始冒险')}
      </Button>
    </Modal>
  );
}
