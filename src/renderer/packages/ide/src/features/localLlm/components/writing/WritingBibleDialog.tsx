/**
 * 写作设定集窗口：管理角色 / 地点 / 背景等设定条目（名称、类型、别名、触发词、优先级、正文）。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Modal } from 'antd';
import type {
  WritingBibleEntry,
  WritingBibleKind,
} from '../../../../../../../../shared/localLlm/writing';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { Layout, List, ListItem, Form, Hint } from './writingBibleDialogStyled';
import { BibleEntryForm } from './BibleEntryForm';
import { BibleCreateRow } from './BibleCreateRow';
import { KIND_OPTIONS } from './writingBibleDialogHelpers';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 设定集窗口属性
interface WritingBibleDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 项目 ID
  projectId: string;
  // 当前设定条目
  bible: WritingBibleEntry[];
  // 变更后通知
  onChanged: () => void;
}

// 写作设定集窗口
export function WritingBibleDialog(props: WritingBibleDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 条目列表
  const [entries, setEntries] = useState<WritingBibleEntry[]>([]);
  // 选中条目 id
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 名称
  const [name, setName] = useState('');
  // 类型
  const [kind, setKind] = useState<WritingBibleKind>('character');
  // 别名文本
  const [aliases, setAliases] = useState('');
  // 触发词文本
  const [triggers, setTriggers] = useState('');
  // 优先级
  const [priority, setPriority] = useState(50);
  // 总是带上
  const [always, setAlways] = useState(false);
  // 正文
  const [body, setBody] = useState('');
  // 新条目名称
  const [newName, setNewName] = useState('');
  // 新条目类型
  const [newKind, setNewKind] = useState<WritingBibleKind>('character');
  // 保存中
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 辅助生成中
  const [assistBusy, setAssistBusy] = useState(false);
  // 描述备选
  const [options, setOptions] = useState<string[] | null>(null);
  // 建议条目卡片
  const [cards, setCards] = useState<{ name: string; line: string }[] | null>(null);

  // 选中条目
  const selected = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  // 最新选中条目引用（仅在切换选中条目 ID 时填表单，保存同一条目不覆盖草稿）
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const selectedEntryId = selected?.id ?? null;
  // 弹窗上一次打开状态
  const prevOpenRef = useRef(false);
  // 把选中条目载入表单
  useEffect(() => {
    const s = selectedRef.current;
    if (!s) return;
    setName(s.name);
    setKind(s.kind);
    setAliases(s.aliases.join(', '));
    setTriggers(s.triggers.join(', '));
    setPriority(s.priority);
    setAlways(s.always);
    setBody(s.body);
  }, [selectedEntryId]);

  // 打开时复制条目并选中第一个
  useEffect(() => {
    if (!props.open) {
      prevOpenRef.current = false;
      return;
    }
    if (prevOpenRef.current) return;
    prevOpenRef.current = true;
    setEntries(props.bible);
    setSelectedId(props.bible[0]?.id ?? null);
    setMessage(null);
    setNewName('');
  }, [props.open, props.bible]);

  // 新建条目
  const handleCreate = useCallback(async () => {
    if (!newName.trim() || busy) return;
    setBusy(true);
    try {
      const created = await localLlmApi.writingBibleCreate(
        props.projectId,
        newName.trim(),
        newKind,
      );
      setEntries((previous) => [...previous, created]);
      setSelectedId(created.id);
      setNewName('');
      props.onChanged();
    } catch {
      setMessage(t('llm.新建条目失败，请重试'));
    } finally {
      setBusy(false);
    }
  }, [busy, newKind, newName, props, t]);

  // 保存选中条目
  const handleSave = useCallback(async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const saved = await localLlmApi.writingBibleSave(props.projectId, {
        ...selected,
        name: name.trim() || selected.name,
        kind,
        aliases: aliases
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        triggers: triggers
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        priority,
        always,
        body,
      });
      setEntries((previous) =>
        previous.map((entry) => (entry.id === saved.id ? saved : entry)),
      );
      setMessage(t('llm.已保存'));
      props.onChanged();
    } catch {
      setMessage(t('llm.保存失败，请重试'));
    } finally {
      setBusy(false);
    }
  }, [aliases, always, body, busy, kind, name, priority, props, selected, t, triggers]);

  // 删除选中条目
  const handleDelete = useCallback(async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await localLlmApi.writingBibleDelete(props.projectId, selected.id);
      const nextEntries = entries.filter((entry) => entry.id !== selected.id);
      setEntries(nextEntries);
      setSelectedId((previous) =>
        previous === selected.id ? (nextEntries[0]?.id ?? null) : previous,
      );
      props.onChanged();
    } catch {
      setMessage(t('llm.删除条目失败，请重试'));
    } finally {
      setBusy(false);
    }
  }, [busy, entries, props, selected, t]);

  // 生成三种描述备选
  const handleOptions = useCallback(async () => {
    if (!selected || assistBusy) return;
    setAssistBusy(true);
    try {
      const result = await localLlmApi.writingAssist({
        projectId: props.projectId,
        kind: 'options',
        entryId: selected.id,
      });
      setOptions(result.options ?? []);
      if ((result.options ?? []).length === 0) setMessage(t('llm.模型没有给出可用的备选'));
    } catch {
      setMessage(t('llm.辅助生成失败'));
    } finally {
      setAssistBusy(false);
    }
  }, [assistBusy, props.projectId, selected, t]);

  // 按故事建议新条目
  const handleSuggest = useCallback(async () => {
    if (assistBusy) return;
    setAssistBusy(true);
    try {
      const result = await localLlmApi.writingAssist({
        projectId: props.projectId,
        kind: 'suggest',
        entryKind: newKind,
      });
      setCards(result.cards ?? []);
      if ((result.cards ?? []).length === 0) setMessage(t('llm.模型没有给出建议条目'));
    } catch {
      setMessage(t('llm.辅助生成失败'));
    } finally {
      setAssistBusy(false);
    }
  }, [assistBusy, newKind, props.projectId, t]);

  // 按建议新建条目并带上说明
  const addCard = useCallback(
    async (card: { name: string; line: string }) => {
      if (busy) return;
      setBusy(true);
      try {
        const created = await localLlmApi.writingBibleCreate(props.projectId, card.name, newKind);
        const saved = await localLlmApi.writingBibleSave(props.projectId, { ...created, body: card.line });
        setEntries((previous) => [...previous.filter((item) => item.id !== saved.id), saved]);
        setSelectedId(saved.id);
        setCards((previous) => (previous ?? []).filter((item) => item.name !== card.name));
        props.onChanged();
      } catch {
        setMessage(t('llm.加入失败'));
      } finally {
        setBusy(false);
      }
    },
    [busy, newKind, props, t],
  );

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.设定集')}
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <BibleCreateRow
        newName={newName}
        newKind={newKind}
        busy={busy}
        assistBusy={assistBusy}
        cards={cards}
        onName={(value) => setNewName(value)}
        onKind={(value) => setNewKind(value)}
        onCreate={() => void handleCreate()}
        onSuggest={() => void handleSuggest()}
        onAddCard={(card) => void addCard(card)}
      />
      <Layout>
        <List>
          {entries.map((entry) => {
            // 条目类型标签
            const kindLabel = KIND_OPTIONS.find((option) => option.value === entry.kind)?.label;
            return (
              <ListItem
                key={entry.id}
                type="button"
                $active={entry.id === selectedId}
                onClick={() => setSelectedId(entry.id)}
              >
                {entry.name}（{kindLabel ? t('llm.' + kindLabel) : entry.kind}）
              </ListItem>
            );
          })}
        </List>
        {selected ? (
          <Form>
            <BibleEntryForm
              draft={{ name, kind, aliases, triggers, priority, always, body }}
              problems={selected.problems}
              message={message}
              busy={busy}
              assistBusy={assistBusy}
              options={options}
              onPatch={(patch) => {
                if (patch.name !== undefined) setName(patch.name);
                if (patch.kind !== undefined) setKind(patch.kind);
                if (patch.aliases !== undefined) setAliases(patch.aliases);
                if (patch.triggers !== undefined) setTriggers(patch.triggers);
                if (patch.priority !== undefined) setPriority(patch.priority);
                if (patch.always !== undefined) setAlways(patch.always);
                if (patch.body !== undefined) setBody(patch.body);
              }}
              onSuggestOptions={() => void handleOptions()}
              onApplyOption={(option) => {
                setBody(option);
                setOptions(null);
              }}
              onSave={() => void handleSave()}
              onDelete={() => void handleDelete()}
            />
          </Form>
        ) : (
          <Hint>{t('llm.还没有设定条目。输入名称新建一个。')}</Hint>
        )}
      </Layout>
    </Modal>
  );
}
