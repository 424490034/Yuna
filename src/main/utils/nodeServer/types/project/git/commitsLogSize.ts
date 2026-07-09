export enum CommitsLogSize {
  Max = 'max',
  MaxTwo = 'maxTwo',
  All = 'all',
}

export const CommitsLogSizeDict = {
  [CommitsLogSize.Max]: '最新20条',
  [CommitsLogSize.MaxTwo]: '最新200条',
  [CommitsLogSize.All]: '所有提交',
};

export const CommitsLogSizeToIndex = {
  [CommitsLogSize.Max]: 20,
  [CommitsLogSize.MaxTwo]: 200,
  [CommitsLogSize.All]: 999999,
};

export const CommitsLogSizeOptions = [
  {
    label: CommitsLogSizeDict[CommitsLogSize.Max],
    value: CommitsLogSize.Max,
  },
  {
    label: CommitsLogSizeDict[CommitsLogSize.MaxTwo],
    value: CommitsLogSize.MaxTwo,
  },
  {
    label: CommitsLogSizeDict[CommitsLogSize.All],
    value: CommitsLogSize.All,
  },
];
