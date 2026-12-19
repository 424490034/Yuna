/**
 * dshPrimitivesIconsArtwork — 宿主 primitives 图标（渲染层）。
 *
 * 由官方产品图标 artwork（SVG 文档）在宿主内以独立 SVG 组件呈现：
 * 每个图标按 glyph + 线宽（regular 1 / medium 1.3）取图形，尺寸由调用方 size 决定，
 * 颜色一律 currentColor。覆盖已安装官方客户端 bundle 实际消费但此前缺失的图标集合。
 */
import type { ReactElement } from 'react';

import type { DshIconProps } from './dshPrimitivesIcons';

/** 一个图标的 SVG 描述（外框属性 + 内部标记）。 */
interface DshArtworkIconDef {
  /** viewBox 字符串。 */
  readonly viewBox: string;
  /** 缺省尺寸。 */
  readonly size: number;
  /** 非正方形图标的宽高比（宽/高）。 */
  readonly aspect?: readonly [number, number];
  /** 外框静态属性（React 属性名）。 */
  readonly attrs: Readonly<Record<string, string | number>>;
  /** SVG 内部标记。 */
  readonly html: string;
}

/** 图标定义表（名字 → SVG 描述）。 */
const ARTWORK_ICONS: Readonly<Record<string, DshArtworkIconDef>> = {
  IconCheckCircleFillRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<circle vector-effect=\"non-scaling-stroke\" cx=\"8\" cy=\"8\" r=\"6.5\" stroke=\"currentColor\"></circle><path vector-effect=\"non-scaling-stroke\" d=\"M4.5 8L7 10.5L11.5 6\" stroke=\"currentColor\" stroke-linejoin=\"round\"></path>",
  },
  IconCheckOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4\" stroke=\"currentColor\"></path>",
  },
  IconChevronLeftOutlineMedium: {
    viewBox: "1 1 14 14",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1.3},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M10 4L6.70711 7.29289C6.31658 7.68342 6.31658 8.31658 6.70711 8.70711L10 12\" stroke=\"currentColor\"></path>",
  },
  IconChevronLeftOutlineRegular: {
    viewBox: "1 1 14 14",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M10 4L6.70711 7.29289C6.31658 7.68342 6.31658 8.31658 6.70711 8.70711L10 12\" stroke=\"currentColor\"></path>",
  },
  IconChevronRightOutlineRegular: {
    viewBox: "1 1 14 14",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M6 12L9.29289 8.70711C9.68342 8.31658 9.68342 7.68342 9.29289 7.29289L6 4\" stroke=\"currentColor\"></path>",
  },
  IconChevronsUpDownOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "stroke": "currentColor", "strokeLinecap": "round", "strokeLinejoin": "round", "strokeWidth": 1},
    html: "<path d=\"m5.1 6 2.9-2.9L10.9 6\"></path><path d=\"m5.1 10 2.9 2.9 2.9-2.9\"></path>",
  },
  IconClockOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<circle vector-effect=\"non-scaling-stroke\" cx=\"8\" cy=\"8\" r=\"6.5\" stroke=\"currentColor\"></circle><path vector-effect=\"non-scaling-stroke\" d=\"M8 4V8.5L11 10\" stroke=\"currentColor\"></path>",
  },
  IconCloseOutlineMedium: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1.3},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M2.5 2.5L13.5 13.5\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M13.5 2.5L2.5 13.5\" stroke=\"currentColor\"></path>",
  },
  IconCopyOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<rect vector-effect=\"non-scaling-stroke\" x=\"1.52075\" y=\"4.07373\" width=\"10.3932\" height=\"10.3932\" rx=\"2\" stroke=\"currentColor\"></rect><path d=\"M11.9792 1.53296C13.36 1.53296 14.4792 2.65225 14.4792 4.03296V9.42847C14.4792 10.3756 13.9521 11.1987 13.1755 11.6228V10.3298C13.3652 10.0787 13.4792 9.7674 13.4792 9.42847V4.03296C13.4792 3.20453 12.8077 2.53296 11.9792 2.53296H6.58374C6.27966 2.53301 5.99684 2.6235 5.7605 2.77905H4.42358C4.85652 2.03463 5.66056 1.53304 6.58374 1.53296H11.9792Z\" fill=\"currentColor\"></path>",
  },
  IconDownloadOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 1.95317V10.0469\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M4.25 6.29688L8 10.0469L11.75 6.29688\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469\" stroke=\"currentColor\"></path>",
  },
  IconEllipsisOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path d=\"M3 9C3.55228 9 4 8.55228 4 8C4 7.44772 3.55228 7 3 7C2.44772 7 2 7.44772 2 8C2 8.55228 2.44772 9 3 9Z\" fill=\"currentColor\"></path><path d=\"M8 9C8.55228 9 9 8.55228 9 8C9 7.44772 8.55228 7 8 7C7.44772 7 7 7.44772 7 8C7 8.55228 7.44772 9 8 9Z\" fill=\"currentColor\"></path><path d=\"M13 9C13.5523 9 14 8.55228 14 8C14 7.44772 13.5523 7 13 7C12.4477 7 12 7.44772 12 8C12 8.55228 12.4477 9 13 9Z\" fill=\"currentColor\"></path>",
  },
  IconFlatListOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "stroke": "currentColor", "strokeLinecap": "round", "strokeWidth": 1},
    html: "<path d=\"M6 3.5h7.5M6 8h7.5M6 12.5h7.5\"></path><path d=\"M2.6 3.5h.01M2.6 8h.01M2.6 12.5h.01\"></path>",
  },
  IconFolderCloseRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M3.63501 7.66614H12.3647\" stroke=\"currentColor\"></path>",
  },
  IconGlobeOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M7.99986 14.0887C11.3626 14.0887 14.0886 11.3627 14.0886 7.99998C14.0886 4.63727 11.3626 1.91125 7.99986 1.91125C4.63715 1.91125 1.91113 4.63727 1.91113 7.99998C1.91113 11.3627 4.63715 14.0887 7.99986 14.0887Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M2.34619 8H13.6538\" stroke=\"currentColor\" stroke-linecap=\"square\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M7.99976 14.0889C9.23509 14.0889 10.1743 11.3629 10.1743 8.00006C10.1743 4.63739 9.23509 1.91138 7.99976 1.91138\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M7.99973 14.0889C6.76445 14.0889 5.8252 11.3629 5.8252 8.00006C5.8252 4.63739 6.76445 1.91138 7.99973 1.91138\" stroke=\"currentColor\"></path>",
  },
  IconInfoOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<circle vector-effect=\"non-scaling-stroke\" cx=\"8\" cy=\"8\" r=\"6.5\" stroke=\"currentColor\"></circle><path vector-effect=\"non-scaling-stroke\" d=\"M8 7V11M8 4.5V5.5\" stroke=\"currentColor\"></path>",
  },
  IconListPenOutlineRegular: {
    viewBox: ".5 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M4.9375 5.90295H11.0625\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M4.9375 9.02991H8.27841\" stroke=\"currentColor\"></path><path d=\"M12.5 1.32617C13.3039 1.32617 14 1.95171 14 2.77637V7.61328L13 8.68164V2.77637C13 2.55186 12.8007 2.32617 12.5 2.32617H3.5C3.1993 2.32617 3 2.55186 3 2.77637V13.2246C3.00044 13.4489 3.19963 13.6738 3.5 13.6738H8.32812L7.39258 14.6738H3.5C2.69637 14.6738 2.00042 14.0489 2 13.2246V2.77637C2 1.95171 2.69613 1.32617 3.5 1.32617H12.5Z\" fill=\"currentColor\"></path><path d=\"M8.97212 14.3693C9.17511 14.5723 9.37811 14.7753 9.5811 14.9783C9.67012 14.8953 9.75914 14.8123 9.84815 14.7293C11.4505 13.2352 13.0528 11.7411 14.6551 10.247C14.7441 10.164 14.8331 10.081 14.9221 9.99803C14.5989 9.6748 14.2756 9.35157 13.9524 9.02834C13.8694 9.11736 13.7864 9.20637 13.7034 9.29539C12.2093 10.8977 10.7152 12.5 9.22113 14.1023C9.13813 14.1913 9.05513 14.2803 8.97212 14.3693Z\" fill=\"currentColor\"></path><path d=\"M11.6323 13.7841C11.6323 14.0395 11.6323 14.295 11.6323 14.5504C11.6812 14.5523 11.7301 14.5543 11.779 14.5562C12.659 14.5913 13.539 14.6263 14.419 14.6614C14.4679 14.6633 14.5168 14.6653 14.5657 14.6672C14.5657 14.3339 14.5657 14.0006 14.5657 13.6672C14.5168 13.6692 14.4679 13.6711 14.419 13.6731C13.539 13.7081 12.659 13.7432 11.779 13.7783C11.7301 13.7802 11.6812 13.7821 11.6323 13.7841Z\" fill=\"currentColor\"></path>",
  },
  IconPaperPlaneOutlineRegular: {
    viewBox: "0 .5 15 15",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M4.74024 9.11029L1.82882 7.79865C1.75022 7.76323 1.75026 7.65161 1.82889 7.61626L12.9665 2.60943C13.0354 2.57846 13.1125 2.63213 13.1073 2.70749L12.3914 13.1388C12.3864 13.2117 12.3073 13.2548 12.2433 13.2194L6.12677 9.83657\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M8.44336 11.0825L6.2832 13.2843C6.22048 13.3482 6.11182 13.3038 6.11182 13.2143V9.86772C6.11182 9.84165 6.122 9.8166 6.1402 9.79793L12.972 2.78748\" stroke=\"currentColor\"></path>",
  },
  IconPauseOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M6.5 5V11\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M9.5 5V11\" stroke=\"currentColor\"></path>",
  },
  IconPlayOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M10.3329 7.91346C10.3996 7.95195 10.3996 8.04818 10.3329 8.08667L6.78304 10.1362C6.71638 10.1747 6.63304 10.1266 6.63304 10.0496L6.63304 5.95055C6.63304 5.87357 6.71638 5.82546 6.78304 5.86395L10.3329 7.91346Z\" stroke=\"currentColor\"></path>",
  },
  IconPluginPinwheelOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M7.84457 5.06199C11.6605 4.93876 14.7962 6.14848 14.8484 7.76397C14.8875 8.97461 13.1838 10.0696 10.7215 10.5942\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M5.12742 8.07731C5.00419 4.26138 6.21391 1.12568 7.8294 1.07351C9.04004 1.03441 10.135 2.73808 10.6596 5.20037\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M8.02457 10.6802C4.20865 10.8034 1.07294 9.5937 1.02077 7.97821C0.981678 6.76758 2.68535 5.67262 5.14763 5.14798\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M10.7476 7.89535C10.8708 11.7113 9.66109 14.847 8.0456 14.8991C6.83496 14.9382 5.74 13.2346 5.21536 10.7723\" stroke=\"currentColor\"></path>",
  },
  IconPlusOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 2V14\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M2 8H14\" stroke=\"currentColor\"></path>",
  },
  IconQuestionOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 14,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M5.75 6.69646C5.75 6.29865 5.88196 5.90976 6.12919 5.57899C6.37643 5.24821 6.72783 4.99041 7.13896 4.83817C7.5501 4.68593 8.0025 4.6461 8.43895 4.72371C8.87541 4.80132 9.27632 4.99289 9.59099 5.27419C9.90566 5.55549 10.12 5.91388 10.2068 6.30406C10.2936 6.69423 10.249 7.09866 10.0787 7.4662C9.90843 7.83373 9.62004 8.14787 9.25003 8.36889C9.19476 8.4019 9.13803 8.43262 9.08004 8.46099C8.52566 8.73217 8 9.20817 8 9.82532\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M8 10.7416V11.7416\" stroke=\"currentColor\"></path>",
  },
  IconRefreshOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M14.5001 8C14.5 9.28552 14.1188 10.5422 13.4045 11.611C12.6903 12.6799 11.6752 13.5129 10.4875 14.0049C9.29982 14.4968 7.99295 14.6255 6.73212 14.3747C5.4713 14.124 4.31314 13.505 3.4041 12.596C2.49514 11.687 1.87614 10.5288 1.62537 9.26798C1.37459 8.00716 1.50331 6.70028 1.99525 5.51261C2.48719 4.32494 3.32025 3.30981 4.3891 2.59557C5.45795 1.88134 6.71458 1.50008 8.0001 1.5C9.9001 1.5 11.7001 2.3 13.0001 3.6L14.5001 5.1\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M14.4999 1.5V5.1H10.8999\" stroke=\"currentColor\"></path>",
  },
  IconRemoteConnectionOutlineRegular: {
    viewBox: "0 0 14 14",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none"},
    html: "<path d=\"M10.3574 5.02295C10.3574 4.18592 10.3566 3.60598 10.3086 3.16162C10.2617 2.72854 10.1758 2.49535 10.0527 2.32568C9.95376 2.18922 9.83369 2.06924 9.69727 1.97022C9.5276 1.84716 9.29444 1.76026 8.86133 1.71338C8.41698 1.6653 7.83709 1.66455 7 1.66455C6.16301 1.66455 5.58302 1.66533 5.13867 1.71338C4.70548 1.76026 4.47242 1.84714 4.30274 1.97022C4.16621 2.06926 4.04631 2.18916 3.94727 2.32568C3.82419 2.49537 3.73731 2.72843 3.69043 3.16162C3.64238 3.60597 3.6416 4.18596 3.6416 5.02295V8.97705C3.6416 9.814 3.64239 10.394 3.69043 10.8384C3.73731 11.2716 3.82419 11.5046 3.94727 11.6743C4.04634 11.8109 4.16615 11.9317 4.30274 12.0308C4.47239 12.1537 4.70575 12.2398 5.13867 12.2866C5.58302 12.3347 6.163 12.3355 7 12.3355C7.83709 12.3355 8.41698 12.3347 8.86133 12.2866C9.29443 12.2397 9.5276 12.1538 9.69727 12.0308C9.83387 11.9317 9.95365 11.8109 10.0527 11.6743C10.1757 11.5047 10.2617 11.2714 10.3086 10.8384C10.3566 10.394 10.3574 9.81403 10.3574 8.97705V5.02295ZM11.5576 8.97705C11.5576 9.78758 11.5586 10.4443 11.502 10.9683C11.444 11.5033 11.3204 11.9713 11.0244 12.3794C10.851 12.6184 10.6404 12.8281 10.4014 13.0015C9.9932 13.2975 9.52537 13.4211 8.99024 13.479C8.46635 13.5357 7.81041 13.5347 7 13.5347C6.18948 13.5347 5.53273 13.5357 5.00879 13.479C4.47385 13.4211 4.0057 13.2974 3.59766 13.0015C3.35882 12.8282 3.14886 12.6182 2.97559 12.3794C2.67961 11.9713 2.55597 11.5032 2.49805 10.9683C2.44135 10.4443 2.44238 9.78758 2.44238 8.97705V5.02295C2.44238 4.21243 2.44135 3.55568 2.49805 3.03174C2.55598 2.4968 2.67962 2.02866 2.97559 1.62061C3.14887 1.38177 3.35883 1.17182 3.59766 0.998536C4.00571 0.70257 4.47385 0.578927 5.00879 0.520997C5.53273 0.464302 6.18948 0.465333 7 0.465333C7.81041 0.465333 8.46635 0.464308 8.99024 0.520997C9.52537 0.578905 9.9932 0.702489 10.4014 0.998536C10.6404 1.17191 10.851 1.38158 11.0244 1.62061C11.3204 2.02867 11.444 2.49678 11.502 3.03174C11.5586 3.55568 11.5576 4.21243 11.5576 5.02295V8.97705Z\" fill=\"currentColor\"></path><path d=\"M8.75829 10.2657V11.3653H5.24071V10.2657H8.75829Z\" fill=\"currentColor\"></path>",
  },
  IconRightUpOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path d=\"M11.7256 2.77441C12.5538 2.77469 13.2256 3.44616 13.2256 4.27441V10.1416H12.2256V4.27441C12.2256 3.99844 12.0015 3.77469 11.7256 3.77441H5.7207V2.77441H11.7256Z\" fill=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M2.77441 13.2255L12.3756 3.62427\" stroke=\"currentColor\"></path>",
  },
  IconTrashOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M1.28149 3.88831H14.7187\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M5.41602 3.88833V2.47962C5.41602 2.29282 5.52492 2.11366 5.71876 1.98157C5.9126 1.84948 6.17551 1.77527 6.44964 1.77527H9.55053C9.82466 1.77527 10.0876 1.84948 10.2814 1.98157C10.4753 2.11366 10.5842 2.29282 10.5842 2.47962V3.88833\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M2.57349 3.88831L3.19366 13.2943C3.21937 13.5502 3.33952 13.7872 3.53065 13.9593C3.72178 14.1313 3.97016 14.2259 4.22729 14.2246H11.7728C12.0299 14.2259 12.2783 14.1313 12.4694 13.9593C12.6605 13.7872 12.7807 13.5502 12.8064 13.2943L13.4266 3.88831\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M6.44946 6.98926V11.1238\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M9.55054 6.98926V11.1238\" stroke=\"currentColor\"></path>",
  },
  IconUploadOutlineMedium: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1.3},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 10.0469V1.95317\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M4.25 5.70317L8 1.95317L11.75 5.70317\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469\" stroke=\"currentColor\"></path>",
  },
  IconUserOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1},
    html: "<circle vector-effect=\"non-scaling-stroke\" cx=\"8\" cy=\"4.5\" r=\"2.75\" stroke=\"currentColor\"></circle><path vector-effect=\"non-scaling-stroke\" d=\"M1.5 14C1.5 10.75 4.75 9.5 8 9.5C11.25 9.5 14.5 10.75 14.5 14\" stroke=\"currentColor\"></path>",
  },
  IconWarningOutlineMedium: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeWidth": 1.3},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M8 4.29199V9.79199\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M8 10.708V11.708\" stroke=\"currentColor\"></path>",
  },
  IconWarningTriangleOutlineRegular: {
    viewBox: "0 0 16 16",
    size: 16,
    attrs: {"xmlns": "http://www.w3.org/2000/svg", "fill": "none", "strokeLinecap": "round", "strokeLinejoin": "round", "strokeWidth": 1},
    html: "<path vector-effect=\"non-scaling-stroke\" d=\"M6.87 2.6a1.33 1.33 0 0 1 2.26 0l5.34 9.33A1.33 1.33 0 0 1 13.33 14H2.67a1.33 1.33 0 0 1-1.14-2.07Z\" stroke=\"currentColor\"></path><path vector-effect=\"non-scaling-stroke\" d=\"M8 6v3m0 2.33h.01\" stroke=\"currentColor\"></path>",
  },
};

/** 按名字创建图标组件（尺寸/类名/样式透传）。 */
function createArtworkIcon(name: string): (props: DshIconProps) => ReactElement {
  const def = ARTWORK_ICONS[name];
  const Icon = (props: DshIconProps): ReactElement => {
    const size = props.size ?? def.size;
    const ratio = def.aspect;
    const width = ratio ? (size * ratio[0]) / ratio[1] : size;
    return (
      <svg
        {...def.attrs}
        viewBox={def.viewBox}
        width={width}
        height={size}
        className={props.className}
        style={props.style}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: def.html }}
      />
    );
  };
  Icon.displayName = `DshArtworkIcon(${name})`;
  return Icon;
}

/** 官方产品图标 IconCheckCircleFillRegular。 */
export const DshIconCheckCircleFillRegular = createArtworkIcon('IconCheckCircleFillRegular');
/** 官方产品图标 IconCheckOutlineRegular。 */
export const DshIconCheckOutlineRegular = createArtworkIcon('IconCheckOutlineRegular');
/** 官方产品图标 IconChevronLeftOutlineMedium。 */
export const DshIconChevronLeftOutlineMedium = createArtworkIcon('IconChevronLeftOutlineMedium');
/** 官方产品图标 IconChevronLeftOutlineRegular。 */
export const DshIconChevronLeftOutlineRegular = createArtworkIcon('IconChevronLeftOutlineRegular');
/** 官方产品图标 IconChevronRightOutlineRegular。 */
export const DshIconChevronRightOutlineRegular = createArtworkIcon('IconChevronRightOutlineRegular');
/** 官方产品图标 IconChevronsUpDownOutlineRegular。 */
export const DshIconChevronsUpDownOutlineRegular = createArtworkIcon('IconChevronsUpDownOutlineRegular');
/** 官方产品图标 IconClockOutlineRegular。 */
export const DshIconClockOutlineRegular = createArtworkIcon('IconClockOutlineRegular');
/** 官方产品图标 IconCloseOutlineMedium。 */
export const DshIconCloseOutlineMedium = createArtworkIcon('IconCloseOutlineMedium');
/** 官方产品图标 IconCopyOutlineRegular。 */
export const DshIconCopyOutlineRegular = createArtworkIcon('IconCopyOutlineRegular');
/** 官方产品图标 IconDownloadOutlineRegular。 */
export const DshIconDownloadOutlineRegular = createArtworkIcon('IconDownloadOutlineRegular');
/** 官方产品图标 IconEllipsisOutlineRegular。 */
export const DshIconEllipsisOutlineRegular = createArtworkIcon('IconEllipsisOutlineRegular');
/** 官方产品图标 IconFlatListOutlineRegular。 */
export const DshIconFlatListOutlineRegular = createArtworkIcon('IconFlatListOutlineRegular');
/** 官方产品图标 IconFolderCloseRegular。 */
export const DshIconFolderCloseRegular = createArtworkIcon('IconFolderCloseRegular');
/** 官方产品图标 IconGlobeOutlineRegular。 */
export const DshIconGlobeOutlineRegular = createArtworkIcon('IconGlobeOutlineRegular');
/** 官方产品图标 IconInfoOutlineRegular。 */
export const DshIconInfoOutlineRegular = createArtworkIcon('IconInfoOutlineRegular');
/** 官方产品图标 IconListPenOutlineRegular。 */
export const DshIconListPenOutlineRegular = createArtworkIcon('IconListPenOutlineRegular');
/** 官方产品图标 IconPaperPlaneOutlineRegular。 */
export const DshIconPaperPlaneOutlineRegular = createArtworkIcon('IconPaperPlaneOutlineRegular');
/** 官方产品图标 IconPauseOutlineRegular。 */
export const DshIconPauseOutlineRegular = createArtworkIcon('IconPauseOutlineRegular');
/** 官方产品图标 IconPlayOutlineRegular。 */
export const DshIconPlayOutlineRegular = createArtworkIcon('IconPlayOutlineRegular');
/** 官方产品图标 IconPluginPinwheelOutlineRegular。 */
export const DshIconPluginPinwheelOutlineRegular = createArtworkIcon('IconPluginPinwheelOutlineRegular');
/** 官方产品图标 IconPlusOutlineRegular。 */
export const DshIconPlusOutlineRegular = createArtworkIcon('IconPlusOutlineRegular');
/** 官方产品图标 IconQuestionOutlineRegular。 */
export const DshIconQuestionOutlineRegular = createArtworkIcon('IconQuestionOutlineRegular');
/** 官方产品图标 IconRefreshOutlineRegular。 */
export const DshIconRefreshOutlineRegular = createArtworkIcon('IconRefreshOutlineRegular');
/** 官方产品图标 IconRemoteConnectionOutlineRegular。 */
export const DshIconRemoteConnectionOutlineRegular = createArtworkIcon('IconRemoteConnectionOutlineRegular');
/** 官方产品图标 IconRightUpOutlineRegular。 */
export const DshIconRightUpOutlineRegular = createArtworkIcon('IconRightUpOutlineRegular');
/** 官方产品图标 IconTrashOutlineRegular。 */
export const DshIconTrashOutlineRegular = createArtworkIcon('IconTrashOutlineRegular');
/** 官方产品图标 IconUploadOutlineMedium。 */
export const DshIconUploadOutlineMedium = createArtworkIcon('IconUploadOutlineMedium');
/** 官方产品图标 IconUserOutlineRegular。 */
export const DshIconUserOutlineRegular = createArtworkIcon('IconUserOutlineRegular');
/** 官方产品图标 IconWarningOutlineMedium。 */
export const DshIconWarningOutlineMedium = createArtworkIcon('IconWarningOutlineMedium');
/** 官方产品图标 IconWarningTriangleOutlineRegular。 */
export const DshIconWarningTriangleOutlineRegular = createArtworkIcon('IconWarningTriangleOutlineRegular');
