/**
 * Writing 侧栏的场景信息页：标题、状态、目标、人物与节拍编辑。
 */
import type { ReactElement } from 'react';
import { Input, InputNumber, Select } from 'antd';
import type { WritingChapter, WritingScene, WritingSceneStatus } from '../../../../../../../../shared/localLlm/writing';
import { Field } from './writingSidePanelStyled';
import { STATUS_OPTIONS } from './writingSidePanelHelpers';
import type { SceneFieldPatch } from './writingSidePanelHelpers';

// 场景页属性
interface SideSceneTabProps {
  scene: WritingScene;
  chapter: WritingChapter;
  characterOptions: { value: string; label: string }[];
  bibleOptions: { value: string; label: string }[];
  onPatchScene: (patch: SceneFieldPatch) => void;
  onPatchChapter: (patch: Partial<{ title: string; act: string; summary: string }>) => void;
}

// 场景信息页
export function SideSceneTab(props: SideSceneTabProps): ReactElement {
  const { scene, chapter } = props;
  return (
    <>
      <Field>
        <span>场景标题</span>
        <Input value={scene.title} onChange={(event) => props.onPatchScene({ title: event.target.value })} />
      </Field>
      <Field>
        <span>状态</span>
        <Select
          value={scene.status}
          options={STATUS_OPTIONS}
          onChange={(status: WritingSceneStatus) => props.onPatchScene({ status })}
        />
      </Field>
      <Field>
        <span>目标字数</span>
        <InputNumber
          value={scene.targetWords}
          min={0}
          onChange={(value) => props.onPatchScene({ targetWords: typeof value === 'number' ? value : null })}
        />
      </Field>
      <Field>
        <span>视角人物（POV）</span>
        <Select
          allowClear
          value={scene.pov ?? undefined}
          placeholder="不指定"
          options={props.characterOptions}
          onChange={(value?: string) => props.onPatchScene({ pov: value ?? null })}
        />
      </Field>
      <Field>
        <span>在场人物</span>
        <Select
          mode="multiple"
          allowClear
          value={scene.present ?? []}
          placeholder="选择在场人物"
          options={props.characterOptions}
          onChange={(value: string[]) => props.onPatchScene({ present: value })}
        />
      </Field>
      <Field>
        <span>固定带入的设定</span>
        <Select
          mode="multiple"
          allowClear
          value={scene.sticky ?? []}
          placeholder="选择总是带入提示词的条目"
          options={props.bibleOptions}
          onChange={(value: string[]) => props.onPatchScene({ sticky: value })}
        />
      </Field>
      <Field>
        <span>场景计划 / 节拍</span>
        <Input.TextArea rows={4} value={scene.beats} onChange={(event) => props.onPatchScene({ beats: event.target.value })} />
      </Field>
      <Field>
        <span>已写内容摘要</span>
        <Input.TextArea
          rows={3}
          value={scene.summary}
          onChange={(event) => props.onPatchScene({ summary: event.target.value })}
        />
      </Field>
      <Field>
        <span>章节分组（如「第一幕」）</span>
        <Input value={chapter.act ?? ''} onChange={(event) => props.onPatchChapter({ act: event.target.value })} />
      </Field>
      <Field>
        <span>章节摘要（{chapter.title || '未命名章节'}）</span>
        <Input.TextArea
          rows={3}
          value={chapter.summary}
          onChange={(event) => props.onPatchChapter({ summary: event.target.value })}
        />
      </Field>
    </>
  );
}
