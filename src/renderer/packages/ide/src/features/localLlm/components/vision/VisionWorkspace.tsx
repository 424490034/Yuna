/**
 * 视觉理解工作台：图片/视频导入、抽帧预览与多模态问答（组装组件）。
 */
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import { PictureOutlined, SendOutlined, VideoCameraOutlined, CloseOutlined } from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import type { LocalLlmController } from '../../hooks/useLocalLlmController';
import { useVisionWorkspace } from '../../hooks/useVisionWorkspace';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { ChipPill, Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import {
  CardGrid,
  MetaLine,
  NoticeBar,
  PageCanvas,
  PageHeader,
  PlinthCard,
  CardHead,
  HeadTitleBox,
  HeadActions,
  SideStack,
} from '../plinth/plinthPage.styles';
import { VisionDeployCard } from './VisionDeployCard';
import { VisionGatewayCard } from './VisionGatewayCard';
import {
  ButtonRow,
  ComposerBox,
  ComposerRow,
  ExampleList,
  MessageBubble,
  MessageList,
  PreviewGrid,
  ThumbRow,
} from './visionStyled';

// 工作台属性
interface VisionWorkspaceProps {
  controller: LocalLlmController;
  snapshot: LocalLlmSnapshot;
}

// 示例问题
const EXAMPLES = ['描述这些画面的主要内容', '提取图片里的所有文字', '按时间顺序总结这段视频讲了什么', '视频里出现了哪些人物或物体？'];

// 视觉理解工作台
export function VisionWorkspace({ controller, snapshot }: VisionWorkspaceProps): ReactElement {
  const v = useVisionWorkspace({ snapshot });
  // 读取界面翻译函数
  const t = useLocalLlmT();
  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.本地视觉 · 图片与视频理解')}</Eyebrow>
          <ViewTitle>{t('llm.视觉理解')}</ViewTitle>
          <MetaLine>{t('llm.在本地部署视觉模型，直接看图问答，或把本地视频抽帧后按时间线理解视频内容。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={v.isReady ? 'success' : 'neutral'}>{v.isReady ? t('llm.视觉模型已就绪') : t('llm.视觉模型未加载')}</ChipPill>
        </HeadActions>
      </PageHeader>

      <VisionDeployCard controller={controller} snapshot={snapshot} onDeployed={(id) => v.setChosenId(id)} />
      <VisionGatewayCard />
      {v.error ? <NoticeBar>{t('llm.提示：{{p0}}', { p0: v.error })}</NoticeBar> : null}

      <CardGrid $template="minmax(0, 2.1fr) minmax(280px, 1fr)">
        <PlinthCard>
          <CardHead><h2>{t('llm.画面与对话')}</h2></CardHead>
          {v.images.length > 0 ? (
            <>
              <MetaLine>{v.videoNote ?? t('llm.当前参考素材 {{p0}} 项（发送后保留可继续追问）', { p0: v.images.length })}</MetaLine>
              <PreviewGrid>
                {v.images.slice(0, 16).map((img, idx) => (
                  <div className="preview-item" key={`${idx}-${img.label ?? 'img'}`}>
                    <img src={img.dataUrl} alt={img.label ?? t('llm.图片 {{p0}}', { p0: idx + 1 })} />
                    {img.label ? <span>{img.label}</span> : null}
                  </div>
                ))}
              </PreviewGrid>
              <ButtonRow>
                <Button size="small" icon={<CloseOutlined />} onClick={v.clearImages}>{t('llm.清除附件（{{p0}}）', { p0: v.images.length })}</Button>
              </ButtonRow>
            </>
          ) : (
            <NoticeBar>{t('llm.尚未附加图片或视频帧。点击底部「选择图片」「选择视频」或在输入框 Ctrl+V 粘贴图片；也可直接文字追问上一轮细节。')}</NoticeBar>
          )}
          <MessageList>
            {v.turns.length === 0 ? <MetaLine>{t('llm.首轮发送后参考素材保留，可直接文字继续追问细节。')}</MetaLine> : null}
            {v.turns.map((turn, i) => (
              <MessageBubble key={i} $user={turn.role === 'user'} data-role={turn.role}>
                {turn.text}
                {turn.thumbs?.length ? (
                  <ThumbRow>{turn.thumbs.map((src, k) => <img key={k} src={src} alt={t('llm.缩略图')} />)}</ThumbRow>
                ) : null}
              </MessageBubble>
            ))}
          </MessageList>
          {v.sending ? <NoticeBar>{t('llm.视觉模型正在理解画面，多张图片或视频帧推理可能需要 30–60 秒，请稍候…')}</NoticeBar> : null}
          <ComposerBox>
            <Input.TextArea
              rows={2}
              value={v.prompt}
              placeholder={t('llm.对图片或视频提问，或继续追问上一轮…')}
              onChange={(e) => v.setPrompt(e.target.value)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.items ?? [])
                  .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
                  .map((it) => it.getAsFile())
                  .filter((f): f is File => Boolean(f));
                if (!files.length) return;
                e.preventDefault();
                v.pasteImages(files);
              }}
            />
            <ComposerRow>
              <Button icon={<PictureOutlined />} loading={v.mediaBusy === 'image'} disabled={v.mediaBusy !== null} onClick={() => void v.pickImages()}>
                {t('llm.选择图片')}
              </Button>
              <Button icon={<VideoCameraOutlined />} loading={v.mediaBusy === 'video'} disabled={v.mediaBusy !== null} onClick={() => void v.pickVideo()}>
                {t('llm.选择视频')}
              </Button>
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={v.sending}
                disabled={v.sending || v.loadingModel || !v.prompt.trim() || (v.images.length === 0 && v.turns.length === 0)}
                onClick={() => void v.send()}
              >
                {t('llm.发送')}
              </Button>
            </ComposerRow>
          </ComposerBox>
        </PlinthCard>

        <SideStack>
          <PlinthCard>
            <CardHead><h2>{t('llm.视觉模型')}</h2></CardHead>
            <Select
              value={v.modelId || undefined}
              placeholder={t('llm.选择本地或租卡视觉模型')}
              disabled={v.loadingModel}
              options={[
                {
                  label: t('llm.本地视觉模型（带 mmproj）'),
                  options: v.visionModels.map((m) => ({ value: m.id, label: m.displayName })),
                },
                ...(v.remoteModels.length
                  ? [{
                      label: t('llm.租卡实例模型（经隧道调用）'),
                      options: v.remoteModels.map((m) => ({ value: m.id, label: m.label })),
                    }]
                  : []),
              ]}
              onChange={(val: string) => v.setChosenId(val)}
            />
            <ButtonRow>
              <Button type="primary" loading={v.loadingModel} disabled={v.loadingModel || v.sending || !v.modelId || v.modelId.startsWith('vast/')} onClick={v.handleLoadModel}>
                {v.modelId.startsWith('vast/') ? t('llm.租卡模型远端运行') : v.isReady ? t('llm.重新加载模型') : t('llm.加载模型到显卡')}
              </Button>
            </ButtonRow>
            <MetaLine>{v.modelId.startsWith('vast/') ? t('llm.当前使用租卡远端实例模型（不占用本地显卡），需远端实例已启动带 mmproj 的视觉模型服务。') : t('llm.本地已配对 mmproj 的视觉模型 {{p0}} 个，租卡可选模型 {{p1}} 个。', { p0: v.visionModels.length, p1: v.remoteModels.length })}</MetaLine>
          </PlinthCard>
          <PlinthCard>
            <CardHead><h2>{t('llm.视频抽帧设置')}</h2></CardHead>
            <ButtonRow>
              <span>{t('llm.抽取帧数')}</span>
              <Select value={v.frameCount} options={[4, 8, 16, 24].map((n) => ({ value: n, label: t('llm.{{p0}} 帧', { p0: n }) }))} onChange={v.setFrameCount} />
            </ButtonRow>
            <MetaLine>{t('llm.按视频时长均匀抽帧并缩放到 768px 宽，每帧附带时间标签供模型定位时间点。')}</MetaLine>
          </PlinthCard>
          <PlinthCard>
            <CardHead><h2>{t('llm.示例问题')}</h2></CardHead>
            <ExampleList>
              {EXAMPLES.map((q) => {
                // 示例问题按当前语言展示并填入输入框
                const label = t('llm.' + q);
                return <button type="button" key={q} onClick={() => v.setPrompt(label)}>{label}</button>;
              })}
            </ExampleList>
          </PlinthCard>
        </SideStack>
      </CardGrid>
    </PageCanvas>
  );
}
