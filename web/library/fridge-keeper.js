(() => {
  const stock = read('stock', []);
  const places = [t('冷藏','Fridge'), t('冷冻','Freezer'), t('常温','Pantry')];
  let scope = 'all', editing, search = '';
  const expiry = item => item.date || '9999-12-31';
  const days = item => item.date ? (Date.parse(item.date)-Date.parse(today())) / 86400000 : Infinity;
  const amount = item => String(item.qty) + ' ' + item.unit;
  const ordered = () => stock.filter(item=>item.qty > 0).sort((a,b)=>expiry(a).localeCompare(expiry(b)));
  function save() {
    write('stock',stock);
    editing = null;
    draw();
  }
  function editor(item) {
    const name = h('input',{type:'text',required:true,maxLength:80,value:item.name || ''});
    const qty = h('input',{type:'number',min:0.01,max:999999,step:0.01,value:item.qty || 1,required:true});
    const unit = h('input',{type:'text',maxLength:12,value:item.unit || t('份','portions'),required:true});
    const place = h('select',null,places.map((p,i)=>h('option',{selected:i===item.place},p)));
    const date = h('input',{type:'date',value:item.date || ''});
    function submit() {
      name.value=name.value.trim();
      unit.value=unit.value.trim();
      if (![name,qty,unit,date].every(el=>el.reportValidity())) return;
      if (!stock.includes(item)) stock.push(item);
      Object.assign(item,{name:name.value,qty:qty.valueAsNumber,unit:unit.value,place:place.selectedIndex,date:date.value});
      scope='all'; search='';
      save();
    }
    return h('section',{className:'stack'},
      h('h2',null,item.name ? t('调整食材','Edit food') : t('添加食材','Add food')),
      field(t('食材名称','Food name'),name),
      h('div',{className:'grid'},field(t('数量','Quantity'),qty),field(t('单位','Unit'),unit)),
      field(t('存放位置','Storage'),place),field(t('到期日','Expiry date'),date),
      h('div',{className:'actions'},btn(t('保存食材','Save food'),submit,'primary'),
        btn(t('取消','Cancel'),()=>{editing=null;draw();})));
  }
  function card(item) {
    const d=days(item);
    const when = !item.date ? t('未填到期日','No expiry date') : d<0 ? t('已过期 ','Expired ')+item.date :
      d===0 ? t('今天到期','Expires today') : d<=3 ? t('剩 '+d+' 天',d+' days left') : item.date;
    function consume(q) {
      item.qty=Math.max(0,Math.round((item.qty-q)*100)/100);
      save();
    }
    return h('article',{className:'stack'},
      h('div',{className:'row'},h('strong',null,item.name),h('span',{className:'badge'},amount(item))),
      h('small',null,places[item.place]+'  '+when),
      h('div',{className:'actions'},
        btn(item.qty ? t('调整','Edit') : t('补货','Restock'),()=>{editing=item;draw();}),
        item.qty>1 ? btn('− 1 '+item.unit,()=>consume(1)) : null,
        item.qty ? btn(t('用完','Finish'),()=>consume(item.qty)) : null));
  }
  function suggestions() {
    const items = [...new Set(ordered().filter(i=>days(i)>=0).map(i=>i.name))].slice(0,4);
    const lines = items.map((name,i) => {
      const pair = items.length>2 || (items.length===2 && i===0) ? name+' + '+items[(i+1)%items.length] : name;
      return [t('拌饭','Rice bowl'),t('汤面','Noodle soup'),t('焗饭','Baked rice'),t('卷饼','Wrap')][i]+'  '+pair;
    });
    showText(t('菜单灵感','Menu ideas'),lines.join('\n') || t('没有可用食材','No ingredients available'));
  }
  function draw() {
    if (editing) return root.replaceChildren(editor(editing));
    const inventory = ordered(), due = inventory.filter(i=>days(i)<=3);
    const options = [['all',t('全部库存','In stock')],['due',t('到期提醒','Due soon')],...places.map((v,i)=>[String(i),v]),['used',t('已用完','Used up')]];
    const list = h('div',{className:'list'});
    function filter() {
      const rows = (scope==='used' ? stock.filter(i=>i.qty===0) : scope==='due' ? due : inventory)
        .filter(i=>!/^\d$/.test(scope) || i.place===Number(scope))
        .filter(i=>i.name.toLowerCase().includes(search.trim().toLowerCase()));
      list.replaceChildren(...(rows.length ? rows.map(card) : [h('p',{className:'empty'},
        stock.length ? t('没有匹配的食材','No matches') : t('先记下冰箱里的第一样食材。','Add your first ingredient.'))]));
    }
    root.replaceChildren(
      h('section',{className:'stack'},
        h('div',{className:'row'},h('h2',null,t('在库 ','In stock ')+inventory.length), h('span',{className:'badge'},t('三天内到期或已过期 ','Due within 3 days or expired ')+due.length)),
        h('div',{className:'actions'},btn(t('添加食材','Add food'),()=>{editing={};draw();},'primary'),
          inventory.length ? btn(t('菜单建议','Menu ideas'),suggestions) : null),
        h('div',{className:'grid'},
          field(t('筛选','Filter'),h('select',{'aria-label':t('筛选','Filter'),onchange:e=>{scope=e.target.value;filter();}},options.map(([k,label])=>h('option',{value:k,selected:k===scope},label)))),
          field(t('搜索','Find'),h('input',{type:'search',value:search,oninput:e=>{search=e.target.value;filter();}}))),
        list));
    filter();
  }
  draw();
})();
