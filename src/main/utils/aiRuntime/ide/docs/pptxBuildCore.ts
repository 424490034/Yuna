/**
 * PPTX 演示文稿生成
 *
 * 口径：
 * - 每页包含标题与要点文本框，自动按页生成版式关系；
 * - 文本全部转义，空要点页保留空段落，保证文本框结构完整；
 * - 包内含母版、版式与主题，可直接落盘为 .pptx。
 */

import { buildStoredZip } from './zipStoreCore';
import { escapeXml, xmlDeclaration } from './ooxmlXmlCore';
import {
  PPTX_APP_PROPS,
  PPTX_LAYOUT,
  PPTX_LAYOUT_RELS,
  PPTX_MASTER,
  PPTX_MASTER_RELS,
  PPTX_ROOT_RELS,
  PPTX_THEME,
  pptxContentTypes,
  pptxCoreProps,
  pptxPresentation,
  pptxPresentationRels,
} from './pptxPartsCore';

/** 演示页 */
export interface PptxSlide {
  /** 页标题 */
  title: string;
  /** 要点 */
  bullets?: readonly string[];
}

/** 生成选项 */
export interface PptxOptions {
  /** 标题（写入属性） */
  title?: string;
  /** 作者 */
  author?: string;
}

/** 标题文本框 */
function titleShape(title: string): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="274638"/><a:ext cx="8229600" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr lang="zh-CN" sz="3200" b="1"/><a:t>${escapeXml(title)}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

/** 要点文本框 */
function bodyShape(bullets: readonly string[]): string {
  const paragraphs = bullets
    .map(
      (bullet) =>
        `<a:p><a:pPr marL="342900" indent="-342900"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr><a:r><a:rPr lang="zh-CN" sz="2000"/><a:t>${escapeXml(bullet)}</a:t></a:r></a:p>`,
    )
    .join('');
  const content = paragraphs.length > 0 ? paragraphs : '<a:p><a:endParaRPr lang="zh-CN" sz="2000"/></a:p>';
  return `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1600200"/><a:ext cx="8229600" cy="4525963"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>${content}</p:txBody></p:sp>`;
}

/** 单页 */
function slideXml(slide: PptxSlide): string {
  return `${xmlDeclaration()}<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${titleShape(slide.title)}${bodyShape(slide.bullets ?? [])}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

/** 单页关系 */
const SLIDE_RELS = `${xmlDeclaration()}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`;

/**
 * 生成 PPTX
 *
 * @param slides 演示页
 * @param options 选项
 * @returns 演示文稿字节
 */
export function buildPptx(slides: readonly PptxSlide[], options: PptxOptions = {}): Buffer {
  if (slides.length === 0) throw new Error('至少需要一页');
  const title = options.title ?? '演示文稿';
  const author = options.author ?? 'yuan';

  const entries = [
    { path: '[Content_Types].xml', content: pptxContentTypes(slides.length) },
    { path: '_rels/.rels', content: PPTX_ROOT_RELS },
    { path: 'ppt/presentation.xml', content: pptxPresentation(slides.length) },
    { path: 'ppt/_rels/presentation.xml.rels', content: pptxPresentationRels(slides.length) },
    { path: 'ppt/slideMasters/slideMaster1.xml', content: PPTX_MASTER },
    { path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', content: PPTX_MASTER_RELS },
    { path: 'ppt/slideLayouts/slideLayout1.xml', content: PPTX_LAYOUT },
    { path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', content: PPTX_LAYOUT_RELS },
    { path: 'ppt/theme/theme1.xml', content: PPTX_THEME },
    ...slides.flatMap((slide, index) => [
      { path: `ppt/slides/slide${index + 1}.xml`, content: slideXml(slide) },
      { path: `ppt/slides/_rels/slide${index + 1}.xml.rels`, content: SLIDE_RELS },
    ]),
    { path: 'docProps/core.xml', content: pptxCoreProps(title, author) },
    { path: 'docProps/app.xml', content: PPTX_APP_PROPS },
  ];

  return buildStoredZip(entries);
}
