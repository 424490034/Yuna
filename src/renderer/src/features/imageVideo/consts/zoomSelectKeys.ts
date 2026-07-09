export enum ZoomSelectKeys {
  Ten = '10',
  TwentyFive = '25',
  Fifty = '50',
  SeventyFive = '75',
  OneHundred = '100',
  TwoHundred = '200',
  ThreeHundred = '300',
  FourHundred = '400',
  FiveHundred = '500',
  SixHundred = '600',
  SevenHundred = '700',
  EightHundred = '800',
}

export const ZoomSelectDict = {
  [ZoomSelectKeys.Ten]: '10%',
  [ZoomSelectKeys.TwentyFive]: '25%',
  [ZoomSelectKeys.Fifty]: '50%',
  [ZoomSelectKeys.SeventyFive]: '75%',
  [ZoomSelectKeys.OneHundred]: '100%',
  [ZoomSelectKeys.TwoHundred]: '200%',
  [ZoomSelectKeys.ThreeHundred]: '300%',
  [ZoomSelectKeys.FourHundred]: '400%',
  [ZoomSelectKeys.FiveHundred]: '500%',
  [ZoomSelectKeys.SixHundred]: '600%',
  [ZoomSelectKeys.SevenHundred]: '700%',
  [ZoomSelectKeys.EightHundred]: '800%',
};

export const ZoomSelectOptions = [
  {
    label: ZoomSelectDict[ZoomSelectKeys.EightHundred],
    value: ZoomSelectKeys.EightHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.SevenHundred],
    value: ZoomSelectKeys.SevenHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.SixHundred],
    value: ZoomSelectKeys.SixHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.FiveHundred],
    value: ZoomSelectKeys.FiveHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.FourHundred],
    value: ZoomSelectKeys.FourHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.ThreeHundred],
    value: ZoomSelectKeys.ThreeHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.TwoHundred],
    value: ZoomSelectKeys.TwoHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.OneHundred],
    value: ZoomSelectKeys.OneHundred,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.SeventyFive],
    value: ZoomSelectKeys.SeventyFive,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.Fifty],
    value: ZoomSelectKeys.Fifty,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.TwentyFive],
    value: ZoomSelectKeys.TwentyFive,
  },
  {
    label: ZoomSelectDict[ZoomSelectKeys.Ten],
    value: ZoomSelectKeys.Ten,
  },
];
