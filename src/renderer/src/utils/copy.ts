export function copyText(text: string) {
  const input = document.createElement('input');

  input.setAttribute('id', 'input_for_copyText');
  input.value = text;

  document.getElementsByTagName('body')[0].appendChild(input);
  (document.getElementById('input_for_copyText') as HTMLInputElement).select();
  document.execCommand('copy');
  (document.getElementById('input_for_copyText') as HTMLInputElement).remove();
}
