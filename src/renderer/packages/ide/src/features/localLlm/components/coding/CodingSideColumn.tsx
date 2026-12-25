/**
 * Coding 右侧控制列：生成控制（真实模式采样与显存估算）+ 能力说明 + 示例问题。
 */
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { TagOutlined, BookOutlined, BulbOutlined } from '@ant-design/icons';
import type { LocalLlmAllModeDefaults } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { formatBytes } from '../../utils/modelFormat';
import { ChipPill, TabPill } from '../../theme/plinthShell.styles';
import {
  ControlCard,
  ControlTitle,
  ExampleList,
  KvLine,
  NoteText,
  SideColumn,
} from './codingWorkspaceStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 可选模型条目
interface ModelItem {
  id: string;
  name: string;
  loaded: boolean;
}

// 右控制列属性
interface CodingSideColumnProps {
  // 当前选中的模型 ID（null 表示跟随已加载模型）
  modelId: string | null;
  // 可选模型列表
  models: ModelItem[];
  // 更换模型
  onSelectModel: (id: string | null) => void;
  // 点击示例填入输入框
  onPickExample: (text: string) => void;
}

// 示例问题清单（存翻译 key，渲染时再取文案）
const EXAMPLES = [
  'llm.用 Python 实现一个二分查找并写单测',
  'llm.解释闭包是什么，举一个常见坑的例子',
  'llm.写一个防抖函数并说明使用场景',
  'llm.SQL 慢查询一般怎么排查？',
] as const;

// Coding 右侧控制列
export function CodingSideColumn({
  modelId,
  models,
  onSelectModel,
  onPickExample,
}: CodingSideColumnProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 当前解析到的本地模型信息
  const [meta, setMeta] = useState<{ context: string; vram: string; temp: string; maxTokens: string }>({
    context: '—',
    vram: '—',
    temp: t('llm.模式默认'),
    maxTokens: t('llm.模式默认'),
  });

  // 根据当前模型读取上下文、显存估算与 coding 模式采样设置
  useEffect(() => {
    let active = true;
    void Promise.all([localLlmApi.readSnapshot().catch(() => null), localLlmApi.getModeDefaults().catch((): LocalLlmAllModeDefaults => ({}))]).then(
      ([snap, defaults]) => {
        if (!active) return;
        const targetId =
          modelId ??
          snap?.instances.find((i) => i.state === 'ready')?.modelId ??
          snap?.models[0]?.id ??
          null;
        const model = snap?.models.find((m) => m.id === targetId) ?? null;
        const override = targetId ? defaults[targetId]?.coding?.sampling : undefined;
        setMeta({
          context: model?.contextLength ? `${(model.contextLength / 1024).toFixed(0)}K token` : t('llm.4096（默认）'),
          vram: model ? formatBytes(model.estimatedMemoryBytes) : '—',
          temp: override?.temperature !== undefined ? String(override.temperature) : t('llm.模式默认'),
          maxTokens: override?.max_tokens !== undefined ? String(override.max_tokens) : t('llm.模式默认'),
        });
      },
    );
    return () => {
      active = false;
    };
  }, [modelId, t]);

  return (
    <SideColumn aria-label={t('llm.对话控制栏')}>
      <ControlCard>
        <ControlTitle>{t('llm.生成控制')}</ControlTitle>
        <ChipPill>{t('llm.选择对话模型')}</ChipPill>
        <TabPill type="button" $active={modelId === null} onClick={() => onSelectModel(null)}>
          {t('llm.已加载模型')}
        </TabPill>
        <KvLine>
          <span>{t('llm.最大回复')}</span>
          <b>{meta.maxTokens}</b>
        </KvLine>
        <KvLine>
          <span>{t('llm.温度')}</span>
          <b>{meta.temp}</b>
        </KvLine>
        <KvLine>
          <span>{t('llm.上下文上限')}</span>
          <b>{meta.context}</b>
        </KvLine>
        <KvLine>
          <span>{t('llm.显存估算')}</span>
          <b>{meta.vram}</b>
        </KvLine>
        <NoteText>{t('llm.采样与上下文可在模型库的「按模式设置」中按 Coding 模式调整。')}</NoteText>
      </ControlCard>

      <ControlCard>
        <ControlTitle>
          <BookOutlined /> {t('llm.这个模型能做什么？')}
        </ControlTitle>
        <KvLine><span><TagOutlined /> {t('llm.代码解释与查错')}</span></KvLine>
        <KvLine><span>{t('llm.生成脚本、函数与单测')}</span></KvLine>
        <KvLine><span>{t('llm.重构建议与复杂度分析')}</span></KvLine>
        <KvLine><span>{t('llm.支持引用本地文档文件夹')}</span></KvLine>
        <NoteText>{t('llm.{{p0}} 个可选模型源；选择「已加载模型」时直接调用当前在跑的引擎。', { p0: models.length })}</NoteText>
      </ControlCard>

      <ControlCard>
        <ControlTitle>
          <BulbOutlined /> {t('llm.不知道从哪开始？')}
        </ControlTitle>
        <ExampleList>
          {EXAMPLES.map((key) => (
            <ButtonChip
              key={key}
              label={t(key)}
              onPick={() => onPickExample(t(key))}
            />
          ))}
        </ExampleList>
      </ControlCard>
    </SideColumn>
  );
}

// 单个示例胶囊按钮
function ButtonChip({ label, onPick }: { label: string; onPick: () => void }): ReactElement {
  return (
    <TabPill type="button" $active={false} onClick={onPick}>
      {label}
    </TabPill>
  );
}
