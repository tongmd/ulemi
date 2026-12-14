(() => {
  // Codes belong to this pattern, so a chart stays useful across bead brands.
  const codes = '-123456789ABCDEFG';
  const pigments = [null,0x20212c,0xfbf6e9,0x9695a2,0x83412c,0xf26b32,0xc12e35,0xffc848,0xfba5bf,
    0xbe488d,0x724abc,0x272f78,0x287bd8,0x6dcde8,0x188978,0x89c753,0xf1ba91];
  const names = t('橡皮擦 黑 白 灰 棕 橙 红 黄 粉 玫红 紫 靛蓝 蓝 天蓝 青绿 绿 杏',
    'Erase Black White Gray Brown Orange Red Yellow Pink Rose Purple Indigo Blue Sky Teal Green Peach').split(' ');
  const colors = pigments.map(n=>n===null ? null : '#'+n.toString(16).padStart(6,'0'));
  let pattern = read('pattern',{n:16,tiles:'-'.repeat(256)});
  let paint = 6, preview = false, last = null, cursor=0;
  const history = [];
  const chart=h('canvas',{className:'drawing',width:576,height:576,tabIndex:0,'aria-label':t('拼豆图纸','Bead grid')});
  const ctx=chart.getContext('2d');
  const counts=h('div',{className:'list'});
  const undo=btn(t('撤销','Undo'),()=>{pattern=history.pop();commit();});
  const size=h('select',{onchange:()=>resize(Number(size.value))},[12,16,24,32,48].map(n=>h('option',{value:n},n+' × '+n)));
  function swatch(i) {
    if (!i) return document.createTextNode('×');
    const chip=h('canvas',{width:16,height:16,'aria-hidden':'true'});
    const brush=chip.getContext('2d');
    brush.fillStyle=colors[i];
    brush.fillRect(0,0,16,16);
    return chip;
  }
  const brushes=colors.map((color,i)=>{
    const b=btn('',()=>{paint=i;preview=false;draw();});
    b.setAttribute('aria-label',names[i]);
    b.append(swatch(i), ' '+codes[i]);
    return b;
  });
  const toggle=btn('',()=>{preview=!preview;draw();});
  function render() {
    const {n,tiles}=pattern, step=chart.width/n;
    ctx.clearRect(0,0,chart.width,chart.height);
    for(let i=0;i<tiles.length;i++) {
      const code=codes.indexOf(tiles[i]), x=(i%n)*step, y=Math.floor(i/n)*step;
      if (!preview) {
        ctx.strokeStyle='#999999';
        ctx.lineWidth=1;
        ctx.strokeRect(x+.5,y+.5,step-1,step-1);
      }
      if (code>0) {
        ctx.fillStyle=colors[code];
        if (preview) {
          ctx.beginPath();
          ctx.arc(x+step/2,y+step/2,step*.48,0,Math.PI*2);
          ctx.arc(x+step/2,y+step/2,step*.16,0,Math.PI*2,true);
          ctx.fill();
        } else {
          ctx.fillRect(x+1,y+1,step-2,step-2);
          ctx.fillStyle=[1,4,6,9,10,11,12,14].includes(code) ? '#ffffff' : '#111111';
          ctx.font=Math.floor(step*.64)+'px sans-serif';
          ctx.textAlign='center';
          ctx.textBaseline='middle';
          ctx.fillText(tiles[i],x+step/2,y+step/2);
        }
      }
      if (!preview && chart===document.activeElement && cursor===i) {
        ctx.strokeStyle='#131313';ctx.lineWidth=2;
        ctx.strokeRect(x+1,y+1,step-2,step-2);
      }
    }
  }
  function draw() {
    const {n,tiles}=pattern;
    size.value=n;
    toggle.textContent=preview ? t('返回编辑','Edit pattern') : t('拼豆预览','Preview beads');
    undo.disabled=history.length===0;
    brushes.forEach((b,i)=>b.setAttribute('aria-pressed',String(paint===i)));
    const usage=Array(colors.length).fill(0);
    for (const code of tiles) usage[codes.indexOf(code)]++;
    counts.replaceChildren(h('h2',null,t('色号与用量','Bead counts')+'  '+(tiles.length-usage[0])),
      ...usage.flatMap((num,i)=>i && num ? [h('div',{className:'row'},swatch(i),codes[i]+'  '+names[i],h('strong',null,num))] : []));
    render();
  }
  function remember() {
    history.push({...pattern});
    if(history.length>30) history.shift();
  }
  function commit() {
    write('pattern',pattern);
    cursor=Math.min(cursor,pattern.tiles.length-1);
    draw();
  }
  function resize(n) {
    const old=pattern.n;
    remember();
    const sample=x=>Math.floor((x+.5)*old/n);
    pattern={n,tiles:Array.from({length:n*n},(_,i)=>pattern.tiles[sample(Math.floor(i/n))*old+sample(i%n)]).join('')};
    commit();
  }
  function pixel(at) {
    pattern.tiles=pattern.tiles.slice(0,at)+codes[paint]+pattern.tiles.slice(at+1);
  }
  function stroke(e) {
    const {left,top,width,height}=chart.getBoundingClientRect(), n=pattern.n;
    const x=Math.floor((e.clientX-left)*n/width), y=Math.floor((e.clientY-top)*n/height);
    if(x<0 || y<0 || x>=n || y>=n) return;
    const [u,v]=last || [x,y], steps=Math.max(Math.abs(x-u),Math.abs(y-v),1);
    for(let k=1;k<=steps;k++) pixel(Math.round(v+(y-v)*k/steps)*n+Math.round(u+(x-u)*k/steps));
    last=[x,y];
    cursor=y*n+x;
    render();
  }
  chart.onpointerdown=e=>{
    if(preview || !e.isPrimary || e.button!==0) return;
    chart.setPointerCapture(e.pointerId);
    remember();
    stroke(e);
  };
  chart.onpointermove=e=>{if(last && e.isPrimary)stroke(e);};
  chart.onlostpointercapture=()=>{if(last){last=null;commit();}};
  chart.onfocus=chart.onblur=render;
  chart.onkeydown=e=>{
    if(preview) return;
    const directions={ArrowUp:-pattern.n,ArrowDown:pattern.n,ArrowLeft:-1,ArrowRight:1};
    if (e.key===' ' || e.key==='Enter') {remember();pixel(cursor);commit();}
    else if(Object.hasOwn(directions,e.key)) {
      cursor=Math.max(0,Math.min(pattern.tiles.length-1,cursor+directions[e.key]));
      render();
    } else return;
    e.preventDefault();
  };
  function closest(r,g,b,a) {
    if (a<96) return '-';
    let best=Infinity, selected=0;
    pigments.forEach((p,i)=>{
      if(!i) return;
      const delta=2*(r-(p>>16))**2+4*(g-((p>>8)&255))**2+3*(b-(p&255))**2;
      if(delta<best){best=delta;selected=i;}
    });
    return codes[selected];
  }
  const upload=h('input',{type:'file',accept:'image/png,image/jpeg,image/webp'});
  upload.onchange=async()=>{
    const file=upload.files[0];
    if (!file) return;
    upload.value='';
    if(file.size>12*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(file.type)){
      notify(t('请选择 12 MB 以内的 PNG、JPG 或 WebP 图片。','Use a PNG, JPG or WebP up to 12 MB.'));
      return;
    }
    upload.disabled=true;
    try {
      const image=await createImageBitmap(file);
      const n=pattern.n, scale=n/Math.max(image.width,image.height);
      const w=image.width*scale, hgt=image.height*scale;
      const buffer=h('canvas',{width:n,height:n}).getContext('2d');
      buffer.imageSmoothingQuality='high';
      buffer.drawImage(image,(n-w)/2,(n-hgt)/2,w,hgt);
      image.close();
      const {data}=buffer.getImageData(0,0,n,n);
      let tiles='';
      for(let i=0;i<data.length;i+=4) tiles+=closest(data[i],data[i+1],data[i+2],data[i+3]);
      remember();
      pattern={n,tiles};
      preview=false;
      commit();
    } catch {notify(t('无法读取这张图片。','Could not load this image.'));}
    finally { upload.disabled=false; }
  };
  function exportText() {
    const {n,tiles}=pattern;
    const rows=Array.from({length:n},(_,i)=>tiles.slice(i*n,(i+1)*n));
    showText(t('图纸与色号','Pattern and palette'),rows.join('\n')+'\n\n'+colors.map((hex,i)=>codes[i]+' '+names[i]+' '+(hex || '')).join('\n'));
  }
  root.replaceChildren(
    h('section',{className:'stack'},h('div',{className:'row'},field(t('图纸尺寸','Size'),size),undo,toggle),
      chart,h('div',{className:'actions'},brushes),
      h('small',null,t('选色后点按或拖动上色。色号为图纸内编号。','Pick a color, then tap or drag. Codes refer to this palette.'))),
    h('section',{className:'stack'},field(t('从图片取色','Build from a photo'),upload),
      h('div',{className:'actions'},btn(t('导出图纸','Export pattern'),exportText),
        btn(t('清空图纸','Clear'),()=>{remember();pattern.tiles='-'.repeat(pattern.n**2);commit();},'danger')),counts));
  draw();
})();
