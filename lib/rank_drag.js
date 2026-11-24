// Pointer Events work with touch, mouse and pen. Only the grip suppresses scroll.
export function bindRankDrag(list, onReorder) {
  if (!list) return;
  const rows=()=>[...list.querySelectorAll('[data-rank-key]')];
  const updateNumbers=()=>rows().forEach((row,i)=>{row.querySelector('.rank-number').textContent=`${i+1}순위`;});
  for (const grip of list.querySelectorAll('[data-rank-grip]')) {
    grip.onkeydown=event=>{
      if(!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const row=grip.closest('[data-rank-key]'),all=rows(),i=all.indexOf(row),j=i+(event.key==='ArrowUp'?-1:1);
      if(j<0||j>=all.length)return;
      list.insertBefore(row,event.key==='ArrowUp'?all[j]:all[j].nextSibling);
      onReorder(rows().map(r=>r.dataset.rankKey),row.dataset.rankKey);
    };
    grip.onpointerdown=event=>{
      if(!event.isPrimary||event.button!==0)return;
      event.preventDefault();
      const row=grip.closest('[data-rank-key]'),rect=row.getBoundingClientRect(),pointerId=event.pointerId;
      const original=rows().map(r=>r.dataset.rankKey),ghost=row.cloneNode(true),offset=event.clientY-rect.top;
      ghost.classList.add('rank-drag-ghost');ghost.setAttribute('aria-hidden','true');
      Object.assign(ghost.style,{width:`${rect.width}px`,left:`${rect.left}px`,top:`${rect.top}px`});
      document.body.appendChild(ghost);row.classList.add('rank-drag-placeholder');
      document.body.classList.add('ranking-is-dragging');grip.setAttribute('aria-pressed','true');
      const move=e=>{
        if(e.pointerId!==pointerId)return;
        e.preventDefault();ghost.style.top=`${e.clientY-offset}px`;
        if(e.clientY<70)window.scrollBy(0,-12);
        else if(e.clientY>innerHeight-70)window.scrollBy(0,12);
        const before=rows().find(r=>r!==row&&e.clientY<r.getBoundingClientRect().top+r.getBoundingClientRect().height/2);
        list.insertBefore(row,before||null);updateNumbers();
      };
      const finish=e=>{
        if(e.pointerId!==undefined&&e.pointerId!==pointerId)return;
        document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',finish);
        document.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',cancel);
        ghost.remove();row.classList.remove('rank-drag-placeholder');document.body.classList.remove('ranking-is-dragging');
        grip.removeAttribute('aria-pressed');
        onReorder(e.type==='pointercancel'||e.type==='blur'?original:rows().map(r=>r.dataset.rankKey),row.dataset.rankKey);
      };
      const cancel=e=>finish(e);
      document.addEventListener('pointermove',move,{passive:false});document.addEventListener('pointerup',finish);
      document.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);
    };
  }
}
