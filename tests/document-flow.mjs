// Synthetic files only. The original blobs must stay local even when their edited text is submitted.
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function pdf() {
  const stream='BT /F1 14 Tf 40 100 Td (Delivery trial sheet) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out='%PDF-1.4\n';
  const offsets=[];
  for(const [n,item] of objects.entries()) {offsets.push(out.length);out+=(n+1)+' 0 obj\n'+item+'\nendobj\n';}
  const start=out.length;
  out+='xref\n0 6\n0000000000 65535 f \n';
  for(const offset of offsets) out+=String(offset).padStart(10,'0')+' 00000 n \n';
  return Buffer.from(out+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF');
}
const docx=Buffer.from(zipSync({
  'word/document.xml':strToU8('<w:document xmlns:w="urn:test"><w:p><w:r><w:t>试验记录</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>PRIVATE</w:t></w:r></w:p></w:document>'),
  'word/comments.xml':strToU8('<p><t>PRIVATE</t></p>'),
}));
const pptx=Buffer.from(zipSync({
  'ppt/slides/slide1.xml':strToU8('<slide><p><t>试验记录</t></p><sp><nvSpPr><cNvPr hidden="1"/></nvSpPr><p><t>PRIVATE</t></p></sp></slide>'),
  'ppt/slides/slide2.xml':strToU8('<slide show="0"><p><t>PRIVATE</t></p></slide>'),
  'ppt/notesSlides/notesSlide1.xml':strToU8('<p><t>PRIVATE</t></p>'),
}));
export async function checkFiles(page,press) {
  // This flow starts a disposable server with JOEY_GGUF disabled.
  await page.locator('#pair').waitFor();
  assert.match(await page.locator('#intro-mode').innerText(),/预设问题/u);
  assert.doesNotMatch(await page.locator('[data-prompt-text]').textContent(),/社区 AI/u);
  const box = selector => page.locator(selector).boundingBox();
  const [pad, pair, example, copy, preview] = await Promise.all(
    ['#pad','#pair','#example','[data-copy-prompt]','[data-preview-prompt]'].map(box));
  assert(pair.y >= pad.y + pad.height, '代聊按钮应在输入框下方');
  assert(Math.abs(pair.y - example.y) < 2, '手机下方的操作应保持同行');
  assert(Math.abs(copy.y - preview.y) < 2, '复制和查看提示词应保持同行');
  const requests=[];
  const watcher=r=>{if(r.method()==='POST')requests.push(r);};
  page.on('request',watcher);
  const files=[['pdf',pdf(),'Delivery trial sheet'],['docx',docx],['pptx',pptx],['txt',Buffer.from('这是试验记录')],['md',Buffer.from('# 试验记录')]];
  const samples=process.env.LAB_SYNTHETIC_FIXTURES;
  if(samples) for(const ext of ['docx','pptx','pdf']) files.push([ext,readFileSync(join(samples,'sample.'+ext)),'听诊笔']);
  for(const [i,[ext,buffer,match]] of files.entries()) {
    await page.locator('#message:enabled').waitFor();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),press(page.locator('#attach'))]);
    await picker.setFiles({name:'sample.'+ext,mimeType:'application/octet-stream',buffer});
    await page.locator('#file-tip').waitFor({timeout:12000});
    const text=await page.locator('#message').inputValue();
    assert(text.includes(match||'试验记录'),ext+' 文字未能提取');
    assert(!/PRIVATE|NOT_IN_PUBLIC_TEXT/u.test(text));
    if(i!==files.length-1) {
      await press(page.locator('#remove-file'));
      assert.equal(await page.locator('#message').inputValue(),'');
    }
  }
  assert.equal(requests.length,0);
  const approved='用一周时间观察了上班路上的排队时间。';
  await page.locator('#message').fill(approved);
  await press(page.locator('#send'));
  await page.locator('#question').waitFor();
  assert.equal(await page.locator('#question-source').innerText(),'预设问题');
  assert(await page.locator('#pair').isVisible());
  assert.equal(requests.length,1);
  assert.equal(requests[0].headers()['content-type'].split(';')[0],'application/json');
  assert.deepEqual(requests[0].postDataJSON(),{project:approved});
  page.off('request',watcher);
}
