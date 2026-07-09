export function getTimeOfDay(): string {
  const hour = new Date().getHours();

  if (hour < 12) {
    return '上午';
  } else if (hour < 18) {
    return '下午';
  } else {
    return '晚上';
  }
}
