export enum AnimateTypeKeys {
  Music = 'music',
  Static = 'static',
  Animate = 'animate',
}

export const AnimateTypeDict = {
  [AnimateTypeKeys.Static]: '静态壁纸',
  [AnimateTypeKeys.Music]: '音乐壁纸',
  [AnimateTypeKeys.Animate]: '动效壁纸',
};

export const AnimateTypeOptions = [
  {
    label: AnimateTypeDict[AnimateTypeKeys.Static],
    value: AnimateTypeKeys.Static,
  },
  // {
  //   label: AnimateTypeDict[AnimateTypeKeys.Animate],
  //   value: AnimateTypeKeys.Animate,
  // },
  {
    label: AnimateTypeDict[AnimateTypeKeys.Music],
    value: AnimateTypeKeys.Music,
  },
];
