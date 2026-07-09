export function convertString(str: string, startStr = ''): string {
  return `${startStr}${str.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`;
}
