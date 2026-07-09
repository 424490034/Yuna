export const stringReplace = <T extends object>(
  template: string,
  config: T,
  customVerify = ':'
): string =>
  template.replace(
    new RegExp(`${customVerify}([a-z]+)`, 'g'),
    (_, key) => (config[key as keyof T] ?? '') as string
  );
