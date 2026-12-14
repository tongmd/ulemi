(() => {
  const meetings = read('meetings', []);
  let current = meetings[0], editing = !current;
  const input = (value = '', props = {}) => h('input', {type:'text', value, maxLength:120, ...props});
  function save() {
    write('meetings', meetings);
    editing = false;
    draw();
  }
  function summary(m) {
    const lines = [m.name, m.date, m.people, m.decisions, ...m.tasks.map(task =>
      [task.done ? '[x]' : '[ ]', task.text, task.owner, task.due].filter(Boolean).join('  '))];
    showText(t('导出纪要','Export minutes'), lines.filter(Boolean).join('\n'));
  }
  function editor() {
    const name = input(current?.name, {required:true});
    const date = input(current?.date || today(), {type:'date',required:true});
    const people = input(current?.people, {maxLength:500});
    const decisions = h('textarea', {rows:4, maxLength:6000, value:current?.decisions || ''});
    function commit() {
      name.value = name.value.trim();
      if (!name.reportValidity() || !date.reportValidity()) return;
      if (!current) {
        current = {tasks:[]};
        meetings.unshift(current);
      }
      Object.assign(current, {name:name.value, date:date.value, people:people.value.trim(), decisions:decisions.value.trim()});
      save();
    }
    return h('section', {className:'stack'},
      h('h2', null, current ? t('编辑纪要','Edit minutes') : t('新会议','New meeting')),
      field(t('会议主题','Topic'), name), field(t('会议日期','Meeting date'), date),
      field(t('参与人','Attendees'), people), field(t('讨论与决定','Discussion and decisions'), decisions),
      h('div', {className:'actions'}, btn(t('保存会议','Save meeting'), commit, 'primary'),
        meetings.length ? btn(t('取消','Cancel'), () => { current ||= meetings[0]; editing=false; draw(); }) : null));
  }
  function agenda(m) {
    const text = input('', {required:true, maxLength:600});
    const owner = input();
    const due = input('', {type:'date'});
    function add() {
      text.value = text.value.trim();
      if (!text.reportValidity() || !due.reportValidity()) return;
      m.tasks.push({text:text.value, owner:owner.value.trim(), due:due.value, done:false});
      save();
    }
    const open = m.tasks.filter(task => !task.done).length;
    return h('section', {className:'stack'},
      h('div', {className:'row'}, h('h2', null, m.name), h('small', null, m.date)),
      m.people ? h('p', null, m.people) : null,
      m.decisions ? h('div', {className:'stack'}, m.decisions.split('\n').map(s=>h('p',null,s))) : null,
      h('div', {className:'actions'},
        btn(t('编辑纪要','Edit minutes'), () => { editing=true; draw(); }),
        btn(t('导出纪要','Export minutes'), () => summary(m))),
      h('h2',null,t('待办 ','Open tasks ') + open + ' / ' + m.tasks.length),
      h('div',{className:'list'},m.tasks.map(task =>
        h('article',null,
          field(task.text,h('input',{type:'checkbox',checked:task.done,onchange:e=>{task.done=e.target.checked;save();}})),
          h('small',null,[task.owner || t('待认领','Unassigned'), task.due,
            !task.done && task.due && task.due < today() ? t('已逾期','Overdue') : ''].filter(Boolean).join('  '))))),
      field(t('行动项','Action item'), text),
      h('div',{className:'grid'},field(t('责任人','Owner'), owner),field(t('截止日期','Due date'), due)),
      btn(t('添加行动项','Add task'), add, 'primary'));
  }
  function draw() {
    if (editing) return root.replaceChildren(editor());
    const select = h('select',{'aria-label':t('会议记录','Meetings'),onchange:e=>{current=meetings[e.target.selectedIndex];draw();}},
      meetings.map(m => h('option',{selected:m===current},m.date+'  '+m.name)));
    root.replaceChildren(
      h('div',{className:'row'},field(t('会议记录','Meetings'),select),
        btn(t('新建会议','New meeting'),()=>{current=null;editing=true;draw();})),
      agenda(current));
  }
  draw();
})();
