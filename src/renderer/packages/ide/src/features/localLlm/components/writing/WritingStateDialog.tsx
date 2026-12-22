/**
 * 写作状态追踪窗口：查看、新增、结束与删除场景间的状态事实（位置 / 知道 / 携带 / 状态 / 关系等）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
import type {
  WritingBibleEntry,
  WritingOutline,
  WritingStateFact,
  WritingStateKind,
} from '../../../../../../../../shared/localLlm/writing';
import {
  WRITING_STATE_KIND_LABELS,
  activeStateFacts,
} from '../../../../../../../../shared/localLlm/writingState';
import type { WritingStateChange } from '../../../../../../../../shared/localLlm/writingState';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';
import { Row, Hint, FieldWidth } from './writingStateDialogStyled';
import { StateProposals } from './StateProposals';
import { StateFactsList } from './StateFactsList';

// 状态事实类型选项
const KIND_OPTIONS = (Object.keys(WRITING_STATE_KIND_LABELS) as WritingStateKind[]).map(
  (value) => ({ value, label: WRITING_STATE_KIND_LABELS[value] }),
);

// 状态追踪窗口属性
interface WritingStateDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  state: WritingStateFact[];
  bible: WritingBibleEntry[];
  outline: WritingOutline;
  currentSceneId: string | null;
  onChanged: () => void;
}

// 写作状态追踪窗口
export function WritingStateDialog(props: WritingStateDialogProps): ReactElement {
  const [facts, setFacts] = useState<WritingStateFact[]>([]);
  const [entity, setEntity] = useState('');
  const [kind, setKind] = useState<WritingStateKind>('location');
  const [value, setValue] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  // 模型建议的状态变化
  const [proposals, setProposals] = useState<WritingStateChange[]>([]);
  // 正在提取建议
  const [suggesting, setSuggesting] = useState(false);

  // 打开时复制事实
  useEffect(() => {
    if (!props.open) return;
    setFacts(props.state);
    setEntity(props.bible[0]?.id ?? '');
    setKind('location');
    setValue('');
    setAbout('');
    setProposals([]);
  }, [props.open, props.state, props.bible]);

  // 名称查找
  const names = useMemo(
    () => new Map(props.bible.map((entry) => [entry.id, entry.name])),
    [props.bible],
  );
  // 当前场景生效的事实
  const activeIds = useMemo(
    () =>
      new Set(
        props.currentSceneId
          ? activeStateFacts(facts, props.outline, props.currentSceneId).map((fact) => fact.id)
          : [],
      ),
    [facts, props.outline, props.currentSceneId],
  );

  // 新增事实
  const handleAdd = useCallback(async () => {
    if (busy || !entity || !value.trim() || !props.currentSceneId) return;
    setBusy(true);
    try {
      const fact = await localLlmApi.writingStateAdd(props.projectId, {
        entity,
        kind,
        value: value.trim(),
        about: kind === 'relationship' ? about || null : null,
        from: props.currentSceneId,
        until: null,
      });
      setFacts((previous) => [...previous, fact]);
      setValue('');
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [about, busy, entity, kind, props, value]);

  // 结束事实
  const handleEnd = useCallback(
    async (fact: WritingStateFact) => {
      if (busy || !props.currentSceneId) return;
      setBusy(true);
      try {
        await localLlmApi.writingStateEnd(props.projectId, fact.id, props.currentSceneId);
        setFacts((previous) =>
          previous.map((item) =>
            item.id === fact.id ? { ...item, until: props.currentSceneId } : item,
          ),
        );
        props.onChanged();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  // 删除事实
  const handleDelete = useCallback(
    async (fact: WritingStateFact) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.writingStateDelete(props.projectId, fact.id);
        setFacts((previous) => previous.filter((item) => item.id !== fact.id));
        props.onChanged();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  const bibleOptions = props.bible.map((entry) => ({ value: entry.id, label: entry.name }));

  // 从当前场景提取状态变化建议
  const suggest = useCallback(async () => {
    const sceneId = props.currentSceneId;
    if (suggesting || !sceneId) return;
    setSuggesting(true);
    try {
      setProposals(await localLlmApi.writingStateUpdateSuggest(props.projectId, sceneId));
    } catch {
      setProposals([]);
    } finally {
      setSuggesting(false);
    }
  }, [props.currentSceneId, props.projectId, suggesting]);

  // 应用一条状态变化建议
  const applyProposal = useCallback(
    async (change: WritingStateChange) => {
      const sceneId = props.currentSceneId;
      if (busy || !sceneId) return;
      setBusy(true);
      try {
        if (change.op === 'add') {
          const entry = props.bible.find(
            (item) => item.name.toLowerCase() === change.entity.toLowerCase(),
          );
          const aboutEntry = change.about
            ? props.bible.find(
                (item) => item.name.toLowerCase() === (change.about ?? '').toLowerCase(),
              )
            : undefined;
          const fact = await localLlmApi.writingStateAdd(props.projectId, {
            entity: entry?.id ?? change.entity,
            kind: change.kind,
            value: change.value,
            about: aboutEntry?.id ?? change.about,
            from: sceneId,
            until: null,
          });
          setFacts((previous) => [...previous, fact]);
        } else {
          await localLlmApi.writingStateEnd(props.projectId, change.factId, sceneId);
          setFacts((previous) =>
            previous.map((item) =>
              item.id === change.factId ? { ...item, until: sceneId } : item,
            ),
          );
        }
        setProposals((previous) => previous.filter((item) => item !== change));
        props.onChanged();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  // 一键应用全部建议（顺序回写台账）
  const applyAll = useCallback(async () => {
    const sceneId = props.currentSceneId;
    if (busy || !sceneId || proposals.length === 0) return;
    setBusy(true);
    try {
      for (const change of [...proposals]) {
        if (change.op === 'add') {
          const entry = props.bible.find(
            (item) => item.name.toLowerCase() === change.entity.toLowerCase(),
          );
          const aboutEntry = change.about
            ? props.bible.find(
                (item) => item.name.toLowerCase() === (change.about ?? '').toLowerCase(),
              )
            : undefined;
          const fact = await localLlmApi.writingStateAdd(props.projectId, {
            entity: entry?.id ?? change.entity,
            kind: change.kind,
            value: change.value,
            about: aboutEntry?.id ?? change.about,
            from: sceneId,
            until: null,
          });
          setFacts((previous) => [...previous, fact]);
        } else {
          await localLlmApi.writingStateEnd(props.projectId, change.factId, sceneId);
          setFacts((previous) =>
            previous.map((item) =>
              item.id === change.factId ? { ...item, until: sceneId } : item,
            ),
          );
        }
        setProposals((previous) => previous.filter((item) => item !== change));
      }
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [busy, proposals, props]);

  return (
    <Modal
      open={props.open}
      title="状态追踪"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Hint>状态事实按场景生效：从某个场景开始为真，可以结束于某个场景。写作提示词会带上当前场景生效的事实。</Hint>
      <Row>
        <Button
          size="small"
          loading={suggesting}
          disabled={suggesting || busy || !props.currentSceneId}
          onClick={() => void suggest()}
        >
          从本场景提取状态变化
        </Button>
      </Row>
      {proposals.length > 0 ? (
        <StateProposals
          proposals={proposals}
          busy={busy}
          onApplyAll={() => void applyAll()}
          onApply={(change) => void applyProposal(change)}
        />
      ) : null}
      <StateFactsList
        facts={facts}
        names={names}
        activeIds={activeIds}
        busy={busy}
        onEnd={(fact) => void handleEnd(fact)}
        onDelete={(fact) => void handleDelete(fact)}
      />
      <Row>
        <FieldWidth $w={160}>
          <Select
            value={entity || undefined}
            placeholder="设定条目"
            options={bibleOptions}
            disabled={busy}
            onChange={(value: string) => setEntity(value)}
          />
        </FieldWidth>
        <FieldWidth $w={110}>
          <Select
            value={kind}
            options={KIND_OPTIONS}
            disabled={busy}
            onChange={(value: WritingStateKind) => setKind(value)}
          />
        </FieldWidth>
        {kind === 'relationship' ? (
          <FieldWidth $w={140}>
            <Select
              value={about || undefined}
              placeholder="对象"
              options={bibleOptions}
              disabled={busy}
              onChange={(value: string) => setAbout(value)}
            />
          </FieldWidth>
        ) : null}
        <FieldWidth $w={200}>
          <Input
            value={value}
            placeholder="状态值（单行）"
            disabled={busy}
            onChange={(event) => setValue(event.target.value)}
          />
        </FieldWidth>
        <Button
          type="primary"
          loading={busy}
          disabled={busy || !entity || !value.trim() || !props.currentSceneId}
          onClick={() => void handleAdd()}
        >
          新增事实
        </Button>
      </Row>
      {!props.currentSceneId ? <Hint>请先选择一个场景。</Hint> : null}
    </Modal>
  );
}
