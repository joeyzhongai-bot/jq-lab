import { replyPrompt } from '../utils/talk-prompts.mjs';

// The phone preview is served over HTTP, where the modern clipboard API may be unavailable.
export async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true; } catch { /* Try selection below. */ }
  }
  const legacy: ((command: 'copy') => boolean) | undefined = document.execCommand?.bind(document);
  if (!legacy) return false;
  const temp = document.createElement('textarea');
  temp.readOnly = true;
  temp.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none;font-size:16px';
  temp.value = value;
  const active = document.activeElement;
  document.body.append(temp);
  try {
    temp.focus({ preventScroll: true });
    temp.select();
    temp.setSelectionRange(0, value.length);
    return legacy('copy');
  } catch { return false; }
  finally {
    temp.remove();
    if (active instanceof HTMLElement) active.focus({ preventScroll: true });
  }
}

export function replyTools(form: HTMLFormElement, editor: HTMLTextAreaElement) {
  const copy = form.querySelector<HTMLButtonElement>('[data-copy-prompt]')!;
  const caption = copy.querySelector('span')!;
  const preview = form.querySelector<HTMLButtonElement>('[data-preview-prompt]')!;
  const previewLabel = preview.querySelector<HTMLElement>('[data-preview-label]');
  const prompt = form.querySelector<HTMLElement>('[data-prompt-text]')!;
  const label = caption.textContent!;
  function expand(open: boolean) {
    if (open) prompt.scrollTop = 0;
    prompt.hidden = !open;
    preview.setAttribute('aria-expanded', String(open));
    preview.setAttribute('aria-label', open ? '收起提示词' : '查看提示词');
    if (previewLabel) previewLabel.textContent = open ? '收起提示词' : '看看怎么问';
  }
  function reset() {
    caption.textContent = label;
    copy.removeAttribute('data-copied');
    expand(false);
  }
  preview.onclick = () => expand(prompt.hidden);
  copy.onclick = async () => {
    const text = prompt.textContent!;
    const copied = await copyText(text);
    if (text !== prompt.textContent || form.hidden) return;
    expand(!copied);
    copy.toggleAttribute('data-copied', copied);
    caption.textContent = copied ? '已复制，发给你的 AI' : '请长按复制提示词';
    if (!copied) {
      const range = document.createRange();
      range.selectNodeContents(prompt);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  };
  editor.addEventListener('input', reset);
  // Show a pasted introduction from its first line so it can be reviewed before sending.
  editor.addEventListener('paste', () => {
    if (editor.selectionEnd - editor.selectionStart === editor.value.length) {
      requestAnimationFrame(() => { editor.scrollTop = 0; });
    }
  });
  return (question: string) => {
    prompt.textContent = replyPrompt(question);
    reset();
  };
}
