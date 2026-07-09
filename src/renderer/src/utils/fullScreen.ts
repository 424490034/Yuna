export function openFullScreen(id: string) {
  const element = document.getElementById(id);
  if (!element) {
    return;
  }
  if (element.requestFullscreen) {
    element.requestFullscreen();
  }
}

export function exitFullScreen() {
  document.exitFullscreen();
}
