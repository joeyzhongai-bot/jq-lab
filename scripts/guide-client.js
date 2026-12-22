(() => {
  const id=v=>document.getElementById(v);
  const toc=id('toc');
  const narrow=matchMedia('(max-width:850px)');
  const layout=()=>{toc.open=!narrow.matches;};
  layout();narrow.addEventListener('change',layout);
  document.querySelector('.print').addEventListener('click',()=>window.print());
  let folded=[];
  addEventListener('beforeprint',()=>{
    folded=Array.from(document.querySelectorAll('main details:not([open])'));
    folded.forEach(el=>el.open=true);
  });
  addEventListener('afterprint',()=>folded.forEach(el=>el.open=false));
  const sections=Array.from(document.querySelectorAll('main section'));
  const links=[...toc.querySelectorAll('a')];
  let queued=false;
  function progress() {
    const active=sections.findLastIndex(section=>section.getBoundingClientRect().top<innerHeight*.37);
    links.forEach((link,i)=>{if(i===active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');});
    queued=false;
  }
  progress();
  addEventListener('scroll',()=>{if(!queued){queued=true;requestAnimationFrame(progress);}},{passive:true});
  const total=id('total'),repeat=id('repeat');
  if(!total)return;
  function counts() {
    const n=Number(total.value);
    repeat.max=String(n);repeat.disabled=n===0;
    const m=Math.min(Number(repeat.value),n);
    id('share').textContent=(n*10)+'%';
    id('total-label').textContent=n+' 对';
    id('repeat-label').textContent=m+' 对';
    id('conclusion').textContent=n<3?'先停下招新，问问哪几次介绍没帮上忙。':n<4?'继续做同一类题，看看下次能不能多回来一对。':m<2?'先问问做过一次的人，为什么没打算再合作。':'可以小范围试第二道题。';
  }
  total.addEventListener('input',counts);
  repeat.addEventListener('input',counts);
  counts();
})();
