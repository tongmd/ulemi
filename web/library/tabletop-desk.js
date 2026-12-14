(() => {
  const room = read('room',{players:[],active:null,round:1,rolls:[],notes:''});
  let faces=20, count=1;
  function save() { write('room',room);draw(); }
  function order() {
    const players=room.players;
    const name=h('input',{type:'text',required:true,maxLength:48});
    const score=h('input',{type:'number',value:0,min:-999,max:999,required:true});
    const pos=players.findIndex(p=>p.id===room.active);
    function join() {
      name.value=name.value.trim();
      if (!name.reportValidity() || !score.reportValidity()) return;
      players.push({name:name.value,score:score.valueAsNumber,id:uid()});
      players.sort((a,b)=>b.score-a.score);
      if (!room.started) room.active=players[0].id;
      save();
    }
    function next() {
      const i=(pos+1)%players.length;
      room.started=true;
      if (!i) room.round++;
      room.active=players[i].id;
      save();
    }
    function remove(i) {
      if (pos===i) room.active=players[(i+1)%players.length].id;
      players.splice(i,1);
      if (!players.length) Object.assign(room,{active:null,round:1,started:false});
      save();
    }
    return h('section',{className:'stack'},
      h('div',{className:'row'},h('h2',null,t('第 '+room.round+' 轮','Round '+room.round)),
        players.length ? btn(t('下一位','Next turn'),next,'primary') : null),
      h('div',{className:'list'},players.map((player,i)=>h('article',{className:'row'},
        h('strong',null,player.name+'  '+player.score),
        i===pos ? h('span',{className:'badge'},t('当前行动','Current')) :
          btn(t('切换','Select'),()=>{room.active=player.id;room.started=true;save();}),
        btn(t('移除','Remove'),()=>remove(i),'danger')))),
      h('div',{className:'grid'},field(t('队员','Player'),name),field(t('先攻值','Initiative'),score)),
      btn(t('加入队员','Add player'),join,players.length ? '' : 'primary'));
  }
  function dice() {
    function choose(list,value,set) {
      return h('select',{onchange:e=>set(Number(e.target.value))},
        list.map(n=>h('option',{value:n,selected:n===value},String(n))));
    }
    function roll() {
      const values=[];
      while (values.length<count) {
        const byte=crypto.getRandomValues(new Uint8Array(1))[0];
        if (byte<Math.floor(256/faces)*faces) values.push(1+byte%faces);
      }
      const who=room.players.find(p=>p.id===room.active)?.name;
      room.rolls.unshift([who,count+'d'+faces,values.join(' + ')+' = '+values.reduce((a,b)=>a+b,0)].filter(Boolean).join('  '));
      room.rolls.length=Math.min(room.rolls.length,12);
      save();
    }
    return h('section',{className:'stack'},h('h2',null,t('骰点','Rolls')),
      h('div',{className:'row'},
        field(t('颗数','Count'),choose([1,2,3,4,5,6],count,n=>count=n)),
        field(t('面数','Sides'),choose([4,6,8,10,12,20,100],faces,n=>faces=n)),
        btn(t('掷骰','Roll'),roll)),
      room.rolls.length ? h('output',null,room.rolls[0]) : null,
      room.rolls.length>1 ? h('details',null,h('summary',null,t('最近记录','Recent rolls')),room.rolls.slice(1).map(s=>h('p',null,s))) : null);
  }
  function draw() {
    const notes=h('textarea',{rows:5,maxLength:16000,value:room.notes,oninput:e=>room.notes=e.target.value});
    root.replaceChildren(order(),dice(),h('section',{className:'stack'},field(t('场景笔记','Scene notes'),notes),
      btn(t('保存笔记','Save notes'),()=>{write('room',room);notify(t('笔记已保存','Notes saved'));})));
  }
  draw();
})();
