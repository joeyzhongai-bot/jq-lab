// Read the main document locally. The user reviews extracted text before it can be submitted.
class FileNotice extends Error {}
const decoder = new TextDecoder('utf-8', { fatal: true });
export const projectLimit = 10000;
const documentLimit = 120000;
const maxPages = 100;

async function pdfText(bytes: Uint8Array) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({
    data: bytes, disableFontFace: true, enableXfa: false, useWasm: false,
    cMapPacked: true, cMapUrl: new URL('/_pdf/cmaps/', location.origin).href, verbosity: 0,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > maxPages) throw new FileNotice('请选取 100 页以内的材料，或粘贴项目要点。');
    let result = '';
    let blank = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const pageText = items.map(t => 'str' in t ? t.str + (t.hasEOL ? '\n' : '') : '').join('').trim();
      if (!pageText) blank++;
      // Some PDFs encode common CJK characters as lookalike Kangxi radicals.
      result += pageText.replace(/[\u2F00-\u2FD5]/gu, c => c.normalize('NFKC')) + '\n\n';
      page.cleanup();
      if (result.length > documentLimit) throw new FileNotice('材料文字太长，请粘贴项目要点。');
    }
    return { text: result, blank };
  } finally {
    await task.destroy();
  }
}

async function officeText(bytes: Uint8Array, slides: boolean) {
  const { unzipSync } = await import('fflate');
  let size = 0, pages = 0;
  const files = unzipSync(bytes, {
    filter(entry) {
      const read = slides ? /^ppt\/slides\/slide\d+\.xml$/u.test(entry.name) : entry.name === 'word/document.xml';
      if (!read) return false;
      size += entry.originalSize;
      if (++pages > maxPages || size > 8 * 1024 * 1024) throw new FileNotice('文档过大，请粘贴项目要点。');
      return true;
    },
  });
  const names = Object.keys(files).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  let blank = 0;
  const text = names.map(name => {
    const xml = decoder.decode(files[name]);
    if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw Error();
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error();
    if (slides && /^(?:0|false|off)$/iu.test(doc.documentElement.getAttribute('show') || '')) return '';
    // Ignore hidden PowerPoint shapes and hidden or deleted Word runs. Skip notes and comments by path.
    for (const n of Array.from(doc.getElementsByTagName('*'))) {
      if(slides && n.localName==='cNvPr' && /^(?:1|true|on)$/iu.test(n.getAttribute('hidden')||'')) {
        n.parentElement?.parentElement?.remove();
      } else if (!slides && ['del','moveFrom'].includes(n.localName)) n.remove();
      else if (!slides && ['vanish','webHidden'].includes(n.localName)) {
        const on=Array.from(n.attributes).find(a=>a.localName==='val')?.value;
        if(!/^(?:0|false|off)$/iu.test(on||'') && n.parentElement?.parentElement?.localName==='r') n.parentElement.parentElement.remove();
      }
    }
    const result = Array.from(doc.getElementsByTagNameNS('*', 'p'), p =>
      Array.from(p.getElementsByTagNameNS('*', 't'), el => el.textContent).join('')
    ).filter(Boolean).join('\n');
    if (!result) blank++;
    return result;
  }).join('\n\n');
  return { text, blank };
}

export async function extractProject(file: File) {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!['pdf','pptx','docx','txt','md'].includes(ext)) throw Error('请使用 PDF、PPTX、DOCX、TXT 或 Markdown 文件。');
  if (!file.size || file.size > 10 * 1024 * 1024) throw Error('文件为空或超过 10 MB，可以粘贴要点。');
  let result;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    result = ext === 'pdf' ? await pdfText(bytes) :
      ['pptx','docx'].includes(ext) ? await officeText(bytes, ext === 'pptx') :
      { text: decoder.decode(bytes), blank: 0 };
  } catch (e) {
    if (e instanceof FileNotice) throw e;
    throw Error('读不出这个文件。请检查格式或密码，也可以直接粘贴要点。');
  }
  const text = result.text.replace(/\r\n?/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
  if (!text || text.includes('\0')) throw Error('没有可读文字。扫描件或图片请改为粘贴要点。');
  if (text.length > documentLimit) throw Error('材料文字太长，请粘贴项目要点。');
  return { text, blank: result.blank };
}
