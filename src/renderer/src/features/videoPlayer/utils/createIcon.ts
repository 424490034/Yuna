export function createIcon(html: string, noCls?: boolean) {
  const div = document.createElement('div');
  div.innerHTML = html;
  if (!noCls) div.classList.add('nplayer_icon');
  return (cls?: string) => {
    if (cls) {
      div.classList.add(cls);
    }
    return div;
  };
}
