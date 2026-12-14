(() => {
  const questions = [
    t('今天哪一刻让你愿意把手机放在一旁？','When did you feel like putting your phone away today?'),
    t('今天有什么事比想象中容易？','What turned out to be easier than expected?'),
    t('给今天留下一段声音，你会选哪一段？','Which sound would you keep from today?'),
    t('哪一件小事让你省了时间？','What small thing saved you time?'),
    t('今天你从谁身上学到了一件事？','Who taught you something today?'),
    t('哪件事可以放心留到明天？','What can wait until tomorrow?'),
    t('今天你改变了哪个看法？','What did you change your mind about?'),
    t('哪一刻你最像自己？','When did you feel most like yourself?'),
    t('你今天做的哪件事，一周前的你会感谢？','What would your past self thank you for doing today?'),
    t('如果能把五分钟再过一遍，你选哪五分钟？','Which five minutes would you live again?'),
    t('今天谁给了你意外的帮助？','Who helped you in an unexpected way?'),
    t('今天有什么细节值得专门记下来？','What little detail deserves its own note today?'),
    t('你想把今天的哪个习惯带到下周？','Which habit would you like to keep next week?'),
    t('今天你在哪件事上给自己留了余地？','Where did you give yourself some room today?')
  ];
  const journal = read('journal',{});
  let date = today(), shownDay = date;
  function draw() {
    const entry=journal[date];
    const panel=h('section',{className:'stack'},h('h2',null,date));
    if (!entry) {
      panel.append(btn(t('抽取今日一签','Draw today’s question'),()=>{
        date=shownDay=today();
        if (journal[date]) return draw();
        const recent=new Set(Object.keys(journal).sort().slice(-7).map(d=>journal[d].question));
        const available=questions.filter(question=>!recent.has(question));
        const index=crypto.getRandomValues(new Uint32Array(1))[0] % available.length;
        journal[date]={question:available[index],note:''};
        write('journal',journal);
        draw();
      },'primary'));
    } else {
      const note=h('textarea',{maxLength:3000,rows:5,value:entry.note});
      const save=btn(t('保存日记','Save entry'),()=>{
        entry.note=note.value.trim();
        write('journal',journal);
        draw();
        notify(t('已保存','Saved'));
      },'primary');
      panel.append(h('p',null,entry.question), field(t('我的回答','My answer'),note),save);
    }
    if (date!==today()) panel.append(btn(t('回到今天','Today'),()=>{date=today();draw();}));
    const dates=Object.keys(journal).sort().reverse().filter(d=>d!==date);
    root.replaceChildren(panel,h('section',{className:'list'},
      h('h2',null,t('过往日记','Previous entries')),
      dates.length ? dates.map(d=>h('article',{className:'stack'},
        btn(d,()=>{date=d;draw();}),h('small',null,journal[d].note.slice(0,96) || journal[d].question)))
        : h('p',{className:'empty'},t('每天留下一段话，日后可回来翻阅。','Your earlier entries will appear here.'))));
  }
  draw();
  document.addEventListener('visibilitychange',()=>{
    const note=root.querySelector('textarea');
    if (!document.hidden && shownDay!==today() && (!note || note.value===journal[date]?.note)) {
      if (date===shownDay) date=today();
      shownDay=today();
      draw();
    }
  });
})();
