(()=>{
  const {covers,englishLine,communityVision}=JSON.parse(document.getElementById('variants').textContent);
  const page=document.querySelector('main');
  const panels=Array.from(document.querySelectorAll('.line'));
  const art=document.getElementById('art');
  const slots=[0,1];
  const num=n=>String(n).padStart(2,'0');
  const set=(i,n)=>{
    const el=panels[i];
    const index=(n+covers.length)%covers.length;
    slots[i]=index;
    const item=covers[index],english=item.id==='wonder';
    el.dataset.line=item.id;
    el.querySelector('select').value=String(index);
    el.querySelector('.num').textContent=num(index+1)+' / '+covers.length;
    el.querySelector('.name').textContent=item.idea;
    el.querySelector('.reading').textContent=item.note;
    el.querySelector('h2').lang=english?'en':'zh-CN';
    const [a,b]=el.querySelectorAll('h2 span');
    a.textContent=item.first;b.textContent=item.last;
    const sub=el.querySelector('.sub');
    sub.textContent=english?communityVision.replace('，','，\n'):englishLine;
    sub.lang=english?'zh-CN':'en';
  };
  const mode=key=>{
    page.dataset.mode=key;
    page.querySelector('.all').hidden=key!=='type';
    page.querySelectorAll('button[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===key)));
    if(key==='pair'&&slots[0]===slots[1])set(1,slots[0]+1);
  };
  const select=(i,n)=>{
    const other=1-i,prior=slots[i];
    set(i,n);
    if(page.dataset.mode==='pair'&&slots[other]===slots[i])set(other,prior);
  };
  panels.forEach((el,i)=>{
    el.querySelector('.cover').prepend(art.content.cloneNode(true));
    el.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>select(i,slots[i]+Number(b.dataset.n)));
    el.querySelector('select').onchange=e=>select(i,Number(e.currentTarget.value));
    set(i,slots[i]);
  });
  page.querySelectorAll('button[data-mode]').forEach(b=>b.onclick=()=>mode(b.dataset.mode));
  page.querySelectorAll('[data-choose]').forEach(b=>b.onclick=()=>{
    mode('hero');select(0,Number(b.dataset.choose));page.querySelector('[data-mode=hero]').focus();
  });
  mode('pair');
})();
