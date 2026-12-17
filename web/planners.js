'use strict';

const plannerApi = (() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const viewStates = new WeakMap();
  let svgSeq = 0;

  const tr = (zh, en) => (typeof bilingual === 'function' ? bilingual(zh, en) : (typeof locale !== 'undefined' && locale === 'zh' ? zh : en));
  const hashOf = text => (typeof recordHash === 'function' ? recordHash(String(text)) : String(text).length.toString(36));
  const wrapSafe = fn => (typeof safe === 'function' ? safe(fn) : fn);
  const showNotice = msg => { if (typeof notice === 'function') notice(msg); };
  const storeOf = app => (typeof records !== 'undefined' && records instanceof Map ? records.get(app?.id) : null);

  function svgEl(tag, attrs, kids) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    }
    if (kids) {
      for (const kid of kids) if (kid) node.append(kid);
    }
    return node;
  }

  function buildPanoramaSvg(compact) {
    const uid = ++svgSeq;
    const w = compact ? 480 : 760;
    const h = compact ? 270 : 320;
    const skyId = 'plSky' + uid;
    const riverId = 'plRiver' + uid;

    return svgEl('svg', { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' }, [
      svgEl('defs', null, [
        svgEl('linearGradient', { id: skyId, x1: 0, y1: 0, x2: 0, y2: 1 }, [
          svgEl('stop', { offset: '0%', 'stop-color': '#F6E9D7' }),
          svgEl('stop', { offset: '52%', 'stop-color': '#EEDCC4' }),
          svgEl('stop', { offset: '100%', 'stop-color': '#DCE4D9' })
        ]),
        svgEl('linearGradient', { id: riverId, x1: 0, y1: 0, x2: 1, y2: 1 }, [
          svgEl('stop', { offset: '0%', 'stop-color': '#B9CFC4' }),
          svgEl('stop', { offset: '100%', 'stop-color': '#87A99A' })
        ])
      ]),
      svgEl('rect', { width: w, height: h, fill: `url(#${skyId})` }),
      svgEl('circle', { cx: w * 0.78, cy: h * 0.28, r: compact ? 34 : 44, fill: '#FBF5E9', opacity: '0.82' }),
      svgEl('path', {
        d: `M0 ${h * 0.56} Q ${w * 0.18} ${h * 0.34}, ${w * 0.38} ${h * 0.48} T ${w * 0.78} ${h * 0.42} T ${w} ${h * 0.52} L ${w} ${h} L 0 ${h} Z`,
        fill: '#C9D3C7',
        opacity: '0.72'
      }),
      svgEl('path', {
        d: `M0 ${h * 0.66} Q ${w * 0.25} ${h * 0.47}, ${w * 0.52} ${h * 0.60} T ${w} ${h * 0.54} L ${w} ${h} L 0 ${h} Z`,
        fill: '#9BB0A1',
        opacity: '0.72'
      }),
      svgEl('g', { transform: `translate(${w * 0.64}, ${h * 0.25}) scale(${compact ? 0.8 : 0.96})`, fill: '#46594E', opacity: '0.88' }, [
        svgEl('rect', { x: 26, y: 0, width: 2.4, height: 16 }),
        svgEl('path', { d: 'M12 18 L42 18 L36 12 L18 12 Z' }),
        svgEl('rect', { x: 20, y: 18, width: 14, height: 9 }),
        svgEl('path', { d: 'M9 30 L45 30 L38 24 L16 24 Z' }),
        svgEl('rect', { x: 18, y: 30, width: 18, height: 10 }),
        svgEl('path', { d: 'M6 43 L48 43 L40 37 L14 37 Z' }),
        svgEl('rect', { x: 16, y: 43, width: 22, height: 12 }),
        svgEl('path', { d: 'M3 58 L51 58 L42 52 L12 52 Z' }),
        svgEl('rect', { x: 14, y: 58, width: 26, height: 22 })
      ]),
      svgEl('path', {
        d: `M0 ${h * 0.74} Q ${w * 0.32} ${h * 0.64}, ${w * 0.62} ${h * 0.76} T ${w} ${h * 0.70} L ${w} ${h} L 0 ${h} Z`,
        fill: '#5D7B68'
      }),
      svgEl('path', {
        d: `M${w * 0.08} ${h} C ${w * 0.24} ${h * 0.82}, ${w * 0.48} ${h * 0.85}, ${w * 0.66} ${h * 0.73} C ${w * 0.78} ${h * 0.65}, ${w * 0.88} ${h * 0.70}, ${w} ${h * 0.67} L ${w} ${h} Z`,
        fill: `url(#${riverId})`,
        opacity: '0.86'
      }),
      svgEl('path', {
        d: `M${w * 0.14} ${h * 0.84} C ${w * 0.28} ${h * 0.74}, ${w * 0.42} ${h * 0.78}, ${w * 0.56} ${h * 0.67} C ${w * 0.68} ${h * 0.58}, ${w * 0.76} ${h * 0.62}, ${w * 0.84} ${h * 0.52}`,
        fill: 'none',
        stroke: '#FFF9EE',
        'stroke-width': 2.4,
        'stroke-dasharray': '5 6',
        'stroke-linecap': 'round'
      }),
      svgEl('circle', { cx: w * 0.14, cy: h * 0.84, r: 4.5, fill: '#FFF9EE' }),
      svgEl('circle', { cx: w * 0.56, cy: h * 0.67, r: 4.5, fill: '#FFF9EE' }),
      svgEl('circle', { cx: w * 0.84, cy: h * 0.52, r: 5, fill: '#C45C3E', stroke: '#FFF9EE', 'stroke-width': 2 }),
      svgEl('g', { transform: `translate(${w * 0.12}, ${h * 0.46}) scale(${compact ? 0.82 : 1.05})` }, [
        svgEl('path', { d: 'M0 10 Q 34 2, 68 10 L 64 17 Q 34 11, 4 17 Z', fill: '#B84A39' }),
        svgEl('rect', { x: 8, y: 23, width: 52, height: 5.5, rx: 2, fill: '#B84A39' }),
        svgEl('rect', { x: 14, y: 15, width: 7, height: 56, rx: 2, fill: '#A33E2F' }),
        svgEl('rect', { x: 47, y: 15, width: 7, height: 56, rx: 2, fill: '#A33E2F' }),
        svgEl('rect', { x: 30.5, y: 15, width: 7, height: 10, fill: '#8C3326' })
      ]),
      svgEl('g', { opacity: '0.92' }, [
        svgEl('circle', { cx: w * 0.06, cy: h * 0.36, r: compact ? 28 : 38, fill: '#C76A42' }),
        svgEl('circle', { cx: w * 0.13, cy: h * 0.32, r: compact ? 22 : 30, fill: '#D68756' }),
        svgEl('circle', { cx: w * 0.93, cy: h * 0.38, r: compact ? 26 : 36, fill: '#C76A42' }),
        svgEl('circle', { cx: w * 0.87, cy: h * 0.45, r: compact ? 18 : 25, fill: '#DF9A68' }),
        svgEl('circle', { cx: w * 0.36, cy: h * 0.72, r: 4, fill: '#D47448' }),
        svgEl('circle', { cx: w * 0.43, cy: h * 0.64, r: 3, fill: '#C75C3B' }),
        svgEl('circle', { cx: w * 0.74, cy: h * 0.78, r: 3.5, fill: '#E39B62' })
      ])
    ]);
  }

  function iconCheck() {
    return svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [
      svgEl('path', { d: 'M5 13l4.2 4.2L19 7.5' })
    ]);
  }

  function iconChevron() {
    return svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [
      svgEl('path', { d: 'M9 6l6 6-6 6' })
    ]);
  }

  function iconBookmark(filled) {
    return svgEl('svg', {
      viewBox: '0 0 24 24',
      fill: filled ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': filled ? 1.6 : 1.9,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    }, [
      svgEl('path', { d: 'M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1z' })
    ]);
  }

  function tripCover(compact = true) {
    const wrap = element('div', 'personal-cover planner-cover');
    wrap.append(buildPanoramaSvg(compact !== false));
    return wrap;
  }

  function safeHttpsUrl(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!/^https:\/\/[^/\\]/i.test(trimmed) || /[\s\\]/.test(trimmed)) return null;
    try {
      const u = new URL(trimmed);
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      return u.href;
    } catch {
      return null;
    }
  }

  function readField(app, key) {
    const field = app?.view?.querySelector(`[data-key="${key}"]`);
    if (field && 'value' in field) {
      if (document.activeElement === field) return String(field.value);
      const stored = storeOf(app)?.get(key);
      if (typeof stored === 'string') return stored;
      return String(field.value);
    }
    const stored = storeOf(app)?.get(key);
    return typeof stored === 'string' ? stored : '';
  }

  function focusComposer(prefill) {
    const input = typeof goal !== 'undefined' && goal ? goal : document.querySelector('#goal');
    if (!input) return;
    if (prefill && !input.value.trim()) {
      input.value = prefill;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.focus();
  }

  function makeDetails(title, open) {
    const box = element('details', 'planner-details');
    box.open = !!open;
    const summary = element('summary', '', title);
    const body = element('div', 'planner-details-body');
    box.append(summary, body);
    return { box, summary, body };
  }

  /* ==========================================================================
     Travel Itinerary Parser & Helpers
     ========================================================================== */
  const DAY_ZH_RE = /^(?:#{1,4}\s*)?(?:\*{1,2})?(第\s*(?:\d+|[一二三四五六七八九十两]+)\s*[天日])(?:\s*[：:—–-]\s*|\s+)?(.*?)(?:\*{1,2})?$/;
  const DAY_EN_RE = /^(?:#{1,4}\s*)?(?:\*{1,2})?(Day\s*\d+)(?:\s*[:—–-]\s*|\s+)?(.*?)(?:\*{1,2})?$/i;
  const FOOTER_RE = /^(?:#{1,4}\s*)?(?:\*{1,2})?(预算|费用(?:估算|分项|明细)?|花销|花费|交通(?:与住宿)?|住宿(?:建议)?|随行贴士|实用贴士|贴士|提示|注意事项|假设与说明|假设|备注|行前提醒|Budget|Estimated\s+Costs?|Costs?|Transport(?:ation)?|Accommodation|Tips|Notes?|Assumptions?)(?:\s*[：:]\s*(.*))?(?:\*{1,2})?$/i;
  const TIME_RE = /^(\d{1,2}[:：]\d{2}(?:\s*[-–—~至到]\s*\d{1,2}[:：]\d{2})?|清晨|上午|中午|下午|傍晚|晚上|夜间|Morning|Midday|Afternoon|Evening|Night)\s*(?:[：:]\s*|\s+)(.+)$/i;

  function cleanMd(text) {
    return String(text || '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
  }

  function matchDayHeader(line) {
    const trimmed = line.trim();
    if (!trimmed) return null;
    const zh = DAY_ZH_RE.exec(trimmed);
    if (zh) return { num: zh[1].replace(/\s+/g, ''), subtitle: cleanMd(zh[2] || '') };
    const en = DAY_EN_RE.exec(trimmed);
    if (en) return { num: en[1].replace(/\s+/g, ' '), subtitle: cleanMd(en[2] || '') };
    return null;
  }

  function parseStopLine(rawLine, lineIndex) {
    const stripped = rawLine.trim().replace(/^(?:[-*+]|(?:\d{1,2}[.、]))\s+/, '').trim();
    if (!stripped) return null;
    let time = '';
    let rest = stripped;
    const tm = TIME_RE.exec(stripped);
    if (tm) {
      time = tm[1].replace('：', ':').trim();
      rest = tm[2].trim();
    }
    let place = '';
    let note = '';
    let meta = '';
    const pipeParts = rest.split(/\s*[|｜]\s*/).map(cleanMd).filter(Boolean);
    if (pipeParts.length >= 2) {
      place = pipeParts[0];
      note = pipeParts[1];
      if (pipeParts.length > 2) meta = pipeParts.slice(2).join('  ');
    } else {
      const sepMatch = /^([^—–:：]{2,36})\s*(?:[—–]|[:：]\s+|\s+-\s+)(.+)$/.exec(rest);
      if (sepMatch) {
        place = cleanMd(sepMatch[1]);
        note = cleanMd(sepMatch[2]);
      } else {
        place = cleanMd(rest);
      }
    }
    if (!place) return null;
    return { time, place, note, meta, raw: rawLine, lineIndex };
  }

  function parseItinerary(rawText) {
    const text = String(rawText || '').replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    const preamble = [];
    const days = [];
    const footerSections = [];
    let currentDay = null;
    let currentFooter = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) continue;

      const dayHit = matchDayHeader(trimmed);
      if (dayHit) {
        if (currentDay) currentDay.endLine = i;
        currentFooter = null;
        currentDay = {
          index: days.length,
          num: dayHit.num,
          subtitle: dayHit.subtitle,
          title: dayHit.subtitle ? `${dayHit.num} ${dayHit.subtitle}` : dayHit.num,
          startLine: i,
          endLine: lines.length,
          stops: []
        };
        days.push(currentDay);
        continue;
      }

      if (currentDay || currentFooter) {
        const footerHit = !TIME_RE.test(trimmed) && !/[|｜]/.test(trimmed) ? FOOTER_RE.exec(trimmed) : null;
        if (footerHit) {
          if (currentDay) {
            currentDay.endLine = i;
            currentDay = null;
          }
          currentFooter = { heading: cleanMd(footerHit[1]), lines: [] };
          const inlineBody = cleanMd(footerHit[2] || '');
          if (inlineBody) currentFooter.lines.push(inlineBody);
          footerSections.push(currentFooter);
          continue;
        }
      }

      if (currentFooter) {
        currentFooter.lines.push(trimmed);
      } else if (currentDay) {
        const stop = parseStopLine(line, i);
        if (stop) currentDay.stops.push(stop);
      } else {
        preamble.push(trimmed);
      }
    }

    if (currentDay) currentDay.endLine = lines.length;

    // Trim trailing blank lines from each day's range so splicing preserves spacing cleanly
    for (const day of days) {
      while (day.endLine > day.startLine + 1 && !lines[day.endLine - 1].trim()) {
        day.endLine--;
      }
    }

    return { text, lines, preamble, days, footerSections };
  }

  function travelCheckKey(dayIndex, stop, occ) {
    return 'node.' + hashOf(`tp:${dayIndex}:${stop.time}:${stop.place}:${occ}`);
  }

  function isTravelApp(app) {
    if (!app?.view || !Array.isArray(app?.spec?.actions)) return false;
    if (!app.spec.actions.some(a => a?.id === 'plan')) return false;
    return !!app.view.querySelector('input[data-key="node.destination"], textarea[data-key="node.destination"]');
  }

  function dayNumber(label) {
    const number = label.match(/\d+|[一二三四五六七八九十两]+/)?.[0];
    if (!number || /^\d+$/.test(number)) return Number(number);
    const digit = n => '〇一二三四五六七八九'.indexOf(n.replace('两', '二'));
    if (!number.includes('十')) return digit(number);
    const [tens, ones] = number.split('十');
    return (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0);
  }

  function dayTarget(app, day) {
    return { index: day.index, title: day.title, version: app.version,
      destination: readField(app, 'node.destination'), dates: readField(app, 'node.dates') };
  }

  // Resolve "this day" at submit time. Only the contents are rebased after earlier queued edits.
  function chatDay(app, prompt) {
    const state = viewStates.get(app.view);
    if (state?.kind !== 'travel' || !state.parsed) return;
    if (/[?？]|怎么|如何|为什么|哪|什么|多少|是否|能否|能不能|可不可以|吗|么|建议|推荐|看看|查看|界面|按钮|样式|功能|应用|\b(?:how|what|why|where|when|should|could|can|would|app|button|layout)\b/i.test(prompt)) return;
    const command = prompt.replace(/(?:其他|别的|其余)(?:几)?天(?:不要|别)改/g, '');
    if (/不要改|别改|不改|先不|不用改|\b(?:don't|do not)\s+(?:change|adjust|edit)/i.test(command)) return;
    if (!/改|调整|换|加|去掉|删除|取消|挪|移到|安排(?:一|个|去|在)|放慢|轻松一?点|少走|别走|不要走|别去|不要去|\b(?:change|adjust|replace|add|remove|move|skip|avoid|shorten|make|reduce)\b/i.test(command)) return;
    const mentions = prompt.match(/第\s*(?:\d+|[一二三四五六七八九十两]+)\s*[天日]|这(?:一)?天|当天|\b(?:day\s*\d+|this day)\b/gi);
    if (!mentions) return;
    const days = state.parsed.days;
    const n = /^(?:第|day)/i.test(mentions[0]) ? dayNumber(mentions[0]) : NaN;
    const matches = Number.isNaN(n) ? days.slice(state.activeDay, state.activeDay + 1)
      : days.filter(day => dayNumber(day.num) === n);
    if (mentions.length !== 1 || matches.length !== 1) return { error: tr('请指定行程中的某一天。', 'Specify one day from your itinerary.') };
    return dayTarget(app, matches[0]);
  }

  async function adjustDay(app, target, instruction) {
    if (target.error) throw new Error(target.error);
    const state = viewStates.get(app.view);
    const changed = tr('行程已变化，未覆盖你的编辑。', 'The itinerary changed. Your edits were preserved.');
    if (state?.kind !== 'travel' || app.version !== target.version) throw new Error(changed);
    if (state.revising) throw new Error(tr('正在调整行程，请稍后重试。', 'A revision is in progress. Try again shortly.'));
    state.revising = state.reviseInput.disabled = state.reviseSubmit.disabled = true;
    try {
      await flush(app.id);
      const key = 'node.itinerary';
      const path = '/api/apps/' + app.id + '/records/' + key;
      const raw = readField(app, key);
      const parsed = parseItinerary(raw);
      const day = parsed.days[target.index];
      const sameTrip = () => app.view.contains(state.shell) && app.view.isConnected &&
        app.version === target.version && target.destination === readField(app, 'node.destination') &&
        target.dates === readField(app, 'node.dates');
      if (!sameTrip() || day?.title !== target.title) throw new Error(changed);
      const original = parsed.lines.slice(day.startLine, day.endLine).join('\n').trim();
      const result = await reviseTravelDay(app, day.index, original, instruction);
      const edit = parseItinerary(result?.trim());
      if (edit.lines[0] !== original.split('\n')[0] || edit.days.length !== 1 ||
          !edit.days[0].stops.length || edit.footerSections.length) {
        throw new Error(tr('返回的行程不符合指定日期，未保存。', 'The edit did not match the requested day. Nothing was saved.'));
      }
      if (!sameTrip() || raw !== readField(app, key) || pending.has(path) || conflicts.has(path)) {
        throw Object.assign(new Error(changed), { suggestion: edit.text });
      }
      const lines = raw.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/g);
      const ending = lines[day.endLine - 1].match(/(?:\r\n?|\n)$/)?.[0] || '';
      lines.splice(day.startLine, day.endLine - day.startLine, edit.text + ending);
      const next = lines.join('');
      app.view.querySelector('[data-key="node.itinerary"]').value = next;
      if (!await save(app.id, key, next)) throw new Error(tr('保存失败，请检查冲突面板。', 'Could not save the change. Check the conflict drawer.'));
      refreshTravel(app, state);
      return tr('已更新' + day.num + '行程', 'Updated ' + day.num);
    } finally {
      state.revising = state.reviseInput.disabled = state.reviseSubmit.disabled = false;
    }
  }

  function decorateTravel(app) {
    const view = app.view;
    const origStack = view.firstElementChild;
    const helpNode = origStack?.querySelector(':scope > p');
    const destField = view.querySelector('[data-key="node.destination"]')?.closest('.field');
    const datesField = view.querySelector('[data-key="node.dates"]')?.closest('.field');
    const budgetField = view.querySelector('[data-key="node.budget"]')?.closest('.field');
    const prefField = view.querySelector('[data-key="node.preferences"]')?.closest('.field');
    const itinField = view.querySelector('[data-key="node.itinerary"]')?.closest('.field');
    const runBtn = origStack?.querySelector('.a2-card > button.primary, button.primary');

    if (!destField || !itinField) return;

    const shell = element('div', 'planner-shell planner-travel');

    // Hero card
    const hero = element('section', 'planner-hero');
    const banner = element('div', 'planner-banner');
    banner.append(buildPanoramaSvg(false));
    const heroInfo = element('div', 'planner-hero-info');
    const heroText = element('div', 'planner-hero-text');
    const heroTitle = element('h2', 'planner-hero-title');
    const heroSub = element('p', 'planner-hero-sub');
    heroText.append(heroTitle, heroSub);
    const chatBtn = button(tr('回对话继续微调', 'Refine in chat'), 'planner-pill-btn', () => focusComposer());
    heroInfo.append(heroText, chatBtn);
    hero.append(banner, heroInfo);

    // Itinerary priority view
    const itineraryZone = element('div', 'planner-itinerary-zone');
    const dayTabs = element('div', 'planner-day-tabs');
    dayTabs.setAttribute('role', 'tablist');
    dayTabs.setAttribute('aria-label', tr('选择行程天数', 'Select trip day'));
    const travelGrid = element('div', 'planner-travel-grid');
    const timelineCard = element('section', 'planner-card planner-timeline-card');
    const asideCard = element('section', 'planner-card planner-notes-card');
    const fallbackCard = element('section', 'planner-card planner-fallback-card');
    travelGrid.append(timelineCard, asideCard);
    itineraryZone.append(dayTabs, travelGrid, fallbackCard);

    // Persistent timeline sub-elements (keeps add-stop & revise inputs alive without losing focus)
    const tlHead = element('div', 'planner-timeline-head');
    const tlTitle = element('div', 'planner-timeline-title');
    const tlRight = element('div', 'planner-timeline-right');
    const tlProgress = element('div', 'planner-progress');
    const reviseToggle = button(tr('调整这天', 'Adjust day'), 'planner-revise-trigger', () => {
      state.reviseOpen = !state.reviseOpen;
      reviseBox.hidden = !state.reviseOpen;
      reviseToggle.setAttribute('aria-expanded', String(state.reviseOpen));
      if (state.reviseOpen) {
        reviseStatus.textContent = '';
        reviseStatus.className = 'planner-revise-status';
        reviseConflictBar.hidden = true;
        reviseInput.focus();
      }
    });
    reviseToggle.setAttribute('aria-expanded', 'false');
    tlRight.append(tlProgress, reviseToggle);
    tlHead.append(tlTitle, tlRight);

    const reviseBox = element('form', 'planner-revise-box');
    reviseBox.hidden = true;
    const reviseInput = element('input', 'planner-clean-input');
    reviseInput.type = 'text';
    reviseInput.maxLength = 400;
    reviseInput.placeholder = tr('说说这一天想怎么调整，例如放慢上午节奏或加一家茶馆', 'Describe how to adjust this day, e.g. slower morning or add a tea house');
    reviseInput.setAttribute('aria-label', tr('单日调整要求', 'Day adjustment request'));
    const reviseSubmit = element('button', 'planner-btn-pine', tr('应用调整', 'Apply'));
    reviseSubmit.type = 'submit';
    const reviseCancel = button(tr('取消', 'Cancel'), 'planner-btn-ghost', () => {
      state.reviseOpen = false;
      reviseBox.hidden = true;
      reviseToggle.setAttribute('aria-expanded', 'false');
    });
    const reviseControls = element('div', 'planner-revise-controls');
    reviseControls.append(reviseSubmit, reviseCancel);
    const reviseStatus = element('div', 'planner-revise-status');
    const reviseConflictBar = element('div', 'planner-revise-controls');
    reviseConflictBar.hidden = true;
    reviseBox.append(reviseInput, reviseControls, reviseStatus, reviseConflictBar);

    const stopList = element('div', 'planner-stop-list');

    const addForm = element('form', 'planner-inline-add');
    const addInput = element('input', 'planner-clean-input');
    addInput.type = 'text';
    addInput.maxLength = 200;
    addInput.placeholder = tr('给这一天加一个想去的地方', 'Add a stop for this day');
    addInput.setAttribute('aria-label', tr('添加到当天行程', 'Add stop to this day'));
    const addSubmit = element('button', 'planner-btn-pine', tr('加入', 'Add'));
    addSubmit.type = 'submit';
    addForm.append(addInput, addSubmit);

    timelineCard.append(tlHead, reviseBox, stopList, addForm);

    // Form container (open card when empty, collapsible details when itinerary exists)
    const formCard = element('section', 'planner-card planner-form-card');
    const formDetails = makeDetails(tr('行程设置与重新规划', 'Trip details and replan'), false);
    const formContent = element('div', 'planner-form-grid');
    const rowTop = element('div', 'planner-form-row');
    if (datesField) rowTop.append(datesField);
    if (budgetField) rowTop.append(budgetField);
    formContent.append(destField);
    if (rowTop.childElementCount) formContent.append(rowTop);
    if (prefField) formContent.append(prefField);
    const formActions = element('div', 'planner-form-actions');
    if (runBtn) formActions.append(runBtn);
    if (helpNode) {
      helpNode.className = 'planner-help';
      formActions.append(helpNode);
    }
    if (formActions.childElementCount) formContent.append(formActions);

    // Raw itinerary details (preserves original textarea with data-key)
    const rawDetails = makeDetails(tr('查看或手动编辑行程原文', 'View or edit raw itinerary'), false);
    const rawWrap = element('div', 'planner-raw-wrap');
    rawWrap.append(itinField);
    rawDetails.body.append(rawWrap);

    shell.append(hero, itineraryZone, formCard, formDetails.box, rawDetails.box);
    view.replaceChildren(shell);

    const state = {
      kind: 'travel',
      shell,
      heroTitle,
      heroSub,
      chatBtn,
      itineraryZone,
      dayTabs,
      travelGrid,
      timelineCard,
      asideCard,
      fallbackCard,
      tlTitle,
      tlProgress,
      reviseToggle,
      reviseBox,
      reviseInput,
      reviseSubmit,
      reviseStatus,
      reviseConflictBar,
      stopList,
      addForm,
      addInput,
      formCard,
      formDetails,
      formContent,
      rawDetails,
      activeDay: 0,
      hasItinerary: null,
      reviseOpen: false,
      revising: false,
      lastSig: '',
      parsed: null
    };
    viewStates.set(view, state);

    // Add stop to active day
    addForm.addEventListener('submit', wrapSafe(async event => {
      event.preventDefault();
      const val = addInput.value.trim();
      if (!val || !state.parsed?.days.length) return;
      const day = state.parsed.days[Math.min(state.activeDay, state.parsed.days.length - 1)];
      if (!day) return;
      const liveLines = readField(app, 'node.itinerary').replace(/\r\n?/g, '\n').split('\n');
      const insertAt = Math.min(day.endLine, liveLines.length);
      liveLines.splice(insertAt, 0, val);
      const nextText = liveLines.join('\n');
      const ta = view.querySelector('[data-key="node.itinerary"]');
      if (ta) ta.value = nextText;
      addInput.value = '';
      state.lastSig = '';
      refreshTravel(app, state);
      await save(app.id, 'node.itinerary', nextText);
      refreshTravel(app, state);
    }));

    reviseBox.addEventListener('submit', wrapSafe(async event => {
      event.preventDefault();
      const instruction = reviseInput.value.trim();
      const day = state.parsed?.days[state.activeDay];
      if (!instruction || !day || state.revising) return;
      reviseConflictBar.hidden = true;
      reviseConflictBar.replaceChildren();
      reviseStatus.className = 'planner-revise-status';
      reviseStatus.textContent = tr('正在调整这一天的安排…', 'Revising this day…');
      try {
        const result = await adjustDay(app, dayTarget(app, day), instruction);
        reviseInput.value = '';
        reviseStatus.textContent = '';
        state.reviseOpen = false;
        reviseBox.hidden = true;
        reviseToggle.setAttribute('aria-expanded', 'false');
        showNotice(result);
      } catch (err) {
        reviseStatus.className = 'planner-revise-status is-error';
        reviseStatus.textContent = err.message;
        if (err.suggestion) {
          const copyBtn = button(tr('复制新方案', 'Copy revised day'), 'planner-pill-btn', wrapSafe(async () => {
            await copyAnswer(err.suggestion);
            copyBtn.textContent = tr('已复制', 'Copied');
          }));
          reviseConflictBar.replaceChildren(copyBtn);
          reviseConflictBar.hidden = false;
        }
      }
    }));

    // Passive input listener so typing updates hero smoothly without interrupting focus
    shell.addEventListener('input', event => {
      const key = event.target?.dataset?.key;
      if (key === 'node.destination' || key === 'node.dates' || key === 'node.budget' || key === 'node.itinerary') {
        refreshTravel(app, state);
      }
    });

    refreshTravel(app, state);
  }

  function refreshTravel(app, state) {
    const destination = readField(app, 'node.destination').trim();
    const dates = readField(app, 'node.dates').trim();
    const budget = readField(app, 'node.budget').trim();
    const rawItinerary = readField(app, 'node.itinerary');
    const trimmedItinerary = rawItinerary.trim();
    const hasItinerary = trimmedItinerary.length > 0;

    state.heroTitle.textContent = destination || app.spec.title || tr('旅行规划', 'Travel planner');
    const metaBits = [dates, budget].filter(Boolean);
    state.heroSub.textContent = metaBits.length
      ? metaBits.join('  ')
      : (hasItinerary
        ? tr('按日查看景点清单，勾选进度或针对单天微调。', 'Review stops by day, check off progress, or adjust a single day.')
        : tr('填写目的地、日期与偏好，生成按日整理的行程清单。', 'Add your destination, dates, and preferences to generate a day-by-day plan.'));
    state.chatBtn.hidden = !hasItinerary;

    // Position form card vs collapsible details without disturbing active text editing
    const activeEl = document.activeElement;
    const formEditing = state.formContent.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName);
    state.itineraryZone.hidden = !hasItinerary;
    if (state.hasItinerary !== hasItinerary && !formEditing) {
      state.hasItinerary = hasItinerary;
      if (hasItinerary) {
        state.formCard.hidden = true;
        state.formDetails.box.hidden = false;
        state.formDetails.body.append(state.formContent);
      } else {
        state.formDetails.box.hidden = true;
        state.formCard.hidden = false;
        state.formCard.append(state.formContent);
      }
    }

    if (!hasItinerary) {
      state.parsed = null;
      state.lastSig = '';
      return;
    }

    const parsed = parseItinerary(rawItinerary);
    state.parsed = parsed;
    const store = storeOf(app);

    const checkStates = [];
    for (const day of parsed.days) {
      const seen = new Map();
      for (const stop of day.stops) {
        const idBase = `${stop.time}\n${stop.place}`;
        const occ = seen.get(idBase) || 0;
        seen.set(idBase, occ + 1);
        const key = travelCheckKey(day.index, stop, occ);
        stop.checkKey = key;
        stop.done = Boolean(store?.get(key));
        checkStates.push(stop.done ? '1' : '0');
      }
    }

    if (parsed.days.length && state.activeDay >= parsed.days.length) {
      state.activeDay = 0;
    }

    const sig = `${trimmedItinerary}\0${state.activeDay}\0${checkStates.join('')}\0${typeof locale !== 'undefined' ? locale : ''}`;
    if (sig === state.lastSig) return;
    state.lastSig = sig;

    const hasDays = parsed.days.length > 0;
    state.dayTabs.hidden = !hasDays;
    state.travelGrid.hidden = !hasDays;
    state.fallbackCard.hidden = hasDays;

    if (!hasDays) {
      state.fallbackCard.replaceChildren(
        element('div', 'planner-notes-title', tr('行程内容', 'Itinerary')),
        element('div', 'planner-raw-prose', trimmedItinerary)
      );
      return;
    }

    // Render day tabs
    state.dayTabs.className = 'planner-day-tabs' + (
      parsed.days.length === 1 ? ' is-single' :
      parsed.days.length === 2 ? ' is-pair' :
      parsed.days.length > 3 ? ' is-scroll' : ''
    );
    state.dayTabs.replaceChildren(...parsed.days.map((day, idx) => {
      const active = idx === state.activeDay;
      const tab = button('', 'planner-day-tab' + (active ? ' active' : ''), () => {
        if (state.activeDay === idx) return;
        state.activeDay = idx;
        state.reviseOpen = false;
        state.reviseBox.hidden = true;
        state.reviseToggle.setAttribute('aria-expanded', 'false');
        state.lastSig = '';
        refreshTravel(app, state);
      });
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(active));
      tab.append(element('span', 'planner-day-num', day.num));
      if (day.subtitle) tab.append(element('span', 'planner-day-place', day.subtitle));
      return tab;
    }));

    // Render active day timeline
    const activeDay = parsed.days[state.activeDay];
    const totalStops = parsed.days.reduce((sum, d) => sum + d.stops.length, 0);
    const doneStops = parsed.days.reduce((sum, d) => sum + d.stops.filter(s => s.done).length, 0);
    state.tlTitle.textContent = activeDay.title;
    state.tlProgress.textContent = totalStops
      ? tr(`已完成 ${doneStops} / ${totalStops} 站`, `${doneStops} / ${totalStops} done`)
      : '';
    state.reviseToggle.hidden = typeof reviseTravelDay !== 'function';

    if (activeDay.stops.length) {
      state.stopList.replaceChildren(...activeDay.stops.map(stop => {
        const row = element('div', 'planner-stop-item');
        const checkBtn = button('', 'planner-check-circle' + (stop.done ? ' done' : ''), wrapSafe(async () => {
          const next = !stop.done;
          stop.done = next;
          await save(app.id, stop.checkKey, next ? true : undefined);
          state.lastSig = '';
          refreshTravel(app, state);
        }));
        checkBtn.setAttribute('role', 'checkbox');
        checkBtn.setAttribute('aria-checked', String(stop.done));
        checkBtn.setAttribute('aria-label', tr(`标记 ${stop.place} 完成状态`, `Toggle ${stop.place}`));
        if (stop.done) checkBtn.append(iconCheck());

        const body = element('div', 'planner-stop-body');
        const top = element('div', 'planner-stop-top');
        top.append(element('span', 'planner-stop-place' + (stop.done ? ' done' : ''), stop.place));
        if (stop.time) top.append(element('span', 'planner-stop-time', stop.time));
        body.append(top);
        if (stop.note) body.append(element('div', 'planner-stop-note', stop.note));
        if (stop.meta) body.append(element('div', 'planner-stop-meta', stop.meta));
        row.append(checkBtn, body);
        return row;
      }));
    } else {
      state.stopList.replaceChildren(
        element('div', 'planner-empty', tr('这一天暂无站点，可在下方直接添加。', 'No stops yet for this day. Add one below.'))
      );
    }

    // Render aside card (preamble + budget/tips footer sections)
    const asideBlocks = [];
    if (parsed.preamble.length) {
      asideBlocks.push({ heading: tr('行程概览', 'Overview'), text: parsed.preamble.join('\n') });
    }
    for (const sec of parsed.footerSections) {
      if (sec.lines.length) asideBlocks.push({ heading: sec.heading, text: sec.lines.join('\n') });
    }
    const hasAside = asideBlocks.length > 0;
    state.asideCard.hidden = !hasAside;
    state.travelGrid.classList.toggle('has-aside', hasAside);
    if (hasAside) {
      const nodes = [element('div', 'planner-notes-title', tr('费用与随行说明', 'Budget and notes'))];
      for (const blk of asideBlocks) {
        const box = element('div', 'planner-note-block');
        box.append(element('div', 'planner-note-heading', blk.heading), element('div', 'planner-note-text', blk.text));
        nodes.push(box);
      }
      state.asideCard.replaceChildren(...nodes);
    }
  }

  /* ==========================================================================
     Paper Watch Parser & Helpers
     ========================================================================== */
  const DOI_URL_RE = /^https:\/\/(?:dx\.)?doi\.org\/(.+)$/i;
  const DATE_VENUE_RE = /^(\d{4}(?:-\d{2}(?:-\d{2})?)?)(?:\s{2,}|\t|\s+)(.*)$/;

  function normalizeDoi(url) {
    const hit = DOI_URL_RE.exec(url);
    if (hit) { try { return decodeURIComponent(hit[1]).trim().toLowerCase(); } catch { return hit[1].trim().toLowerCase(); } }
    return url.trim().toLowerCase();
  }

  function parseMetaLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return { date: '', venue: '' };
    const wide = trimmed.split(/\s{2,}|\t/);
    if (wide.length >= 2) {
      return { date: wide[0].trim(), venue: wide.slice(1).join(' ').trim() };
    }
    const hit = DATE_VENUE_RE.exec(trimmed);
    if (hit) return { date: hit[1].trim(), venue: hit[2].trim() };
    if (/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(trimmed)) return { date: trimmed, venue: '' };
    return { date: '', venue: trimmed };
  }

  function parsePaperText(rawText, sourceLabel) {
    const text = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    if (!text) return { papers: [], unparsed: '' };
    const lines = text.split('\n').map(l => l.trim());
    const papers = [];
    const consumed = new Set();

    let topic = '';
    for (let i = 0; i < lines.length; i++) {
      const url = safeHttpsUrl(lines[i]);
      if (!url) continue;
      const titleIdx = i - 1;
      if (titleIdx >= 0 && lines[titleIdx] && !consumed.has(titleIdx) && !safeHttpsUrl(lines[titleIdx])) {
        const metaIdx = i - 2;
        const hasMeta = metaIdx >= 0 && !consumed.has(metaIdx) && !safeHttpsUrl(lines[metaIdx]);
        if (papers.length === 0 && metaIdx >= 1 && lines[0] && !consumed.has(0) && !safeHttpsUrl(lines[0])) {
          topic = lines[0];
          consumed.add(0);
        }
        const meta = hasMeta ? parseMetaLine(lines[metaIdx]) : { date: '', venue: '' };
        const title = lines[titleIdx];
        const doi = normalizeDoi(url);
        if (hasMeta) consumed.add(metaIdx);
        consumed.add(titleIdx);
        consumed.add(i);
        papers.push({
          doi,
          url,
          title,
          date: meta.date,
          venue: meta.venue,
          topic,
          source: sourceLabel || ''
        });
      }
    }

    if (!papers.length) {
      return { papers: [], unparsed: text };
    }

    const leftovers = lines.filter((line, idx) => line && !consumed.has(idx));
    return { papers, unparsed: leftovers.join('\n') };
  }

  function paperReason(topic, title) {
    const lower = title.toLowerCase();
    const matches = new Map();
    for (const word of topic.split(/\s+/)) {
      const key = word.toLowerCase();
      if (key && lower.includes(key) && !matches.has(key)) matches.set(key, word);
    }
    return matches.size ? tr('标题包含“', 'Title contains “') + [...matches.values()].join(tr('”、“', '”, “')) + '”' : '';
  }

  function collectPapers(app) {
    const store = storeOf(app);
    const byDoi = new Map();
    const unparsedBlocks = [];

    const addBlock = (text, sourceLabel) => {
      const parsed = parsePaperText(text, sourceLabel);
      for (const item of parsed.papers) {
        const existing = byDoi.get(item.doi);
        if (!existing) {
          byDoi.set(item.doi, item);
        } else {
          if (!existing.topic && item.topic) existing.topic = item.topic;
          if (!existing.venue && item.venue) existing.venue = item.venue;
          if (!existing.date && item.date) existing.date = item.date;
        }
      }
      if (parsed.unparsed) {
        unparsedBlocks.push({ source: sourceLabel, text: parsed.unparsed });
      }
    };

    const digestText = readField(app, 'node.digest');
    if (digestText.trim()) addBlock(digestText, tr('最新检索', 'Latest digest'));

    if (store) {
      const noteEntries = [...store.entries()]
        .filter(([k, v]) => k.startsWith('note.') && v && (typeof v.text === 'string' || typeof v === 'string'))
        .sort(([a], [b]) => b.localeCompare(a));
      for (const [, val] of noteEntries) {
        const text = typeof val === 'string' ? val : val.text;
        const label = typeof val === 'object' && val.title ? String(val.title) : tr('已保存记录', 'Saved note');
        if (text && text.trim()) addBlock(text, label);
      }
    }

    return { papers: [...byDoi.values()], unparsedBlocks };
  }

  function paperStateKey(doi) {
    return 'node.pw_' + hashOf('paper:' + doi);
  }

  function readPaperFlags(app, doi) {
    const rec = storeOf(app)?.get(paperStateKey(doi));
    if (!rec || typeof rec !== 'object') return { read: false, saved: false };
    if (rec.doi && rec.doi !== doi) return { read: false, saved: false };
    return { read: Boolean(rec.read), saved: Boolean(rec.saved) };
  }

  function writePaperFlags(app, doi, flags) {
    const key = paperStateKey(doi);
    const value = flags.read || flags.saved ? { doi, read: !!flags.read, saved: !!flags.saved } : undefined;
    return save(app.id, key, value);
  }

  function isPaperApp(app) {
    if (!app?.view || !Array.isArray(app?.spec?.actions)) return false;
    if (!app.spec.actions.some(a => a?.id === 'watch')) return false;
    return !!app.view.querySelector('[data-key="node.topic"]');
  }

  function decoratePapers(app) {
    const view = app.view;
    const origStack = view.firstElementChild;
    const helpNode = origStack?.querySelector(':scope > p');
    const topicField = view.querySelector('[data-key="node.topic"]')?.closest('.field');
    const digestField = view.querySelector('[data-key="node.digest"]')?.closest('.field');
    const runBtn = origStack?.querySelector('.a2-card > button.primary, button.primary');

    if (!topicField || !digestField) return;

    const shell = element('div', 'planner-shell planner-papers');

    // Top Schedule Banner
    const banner = element('section', 'planner-auto-banner');
    const bannerInfo = element('div', 'planner-auto-info');
    const bannerTitleRow = element('div', 'planner-auto-title-row');
    bannerTitleRow.append(
      element('span', 'planner-status-dot'),
      element('span', 'planner-auto-title', tr('定时追踪新论文', 'Scheduled paper watch'))
    );
    const bannerSub = element('p', 'planner-auto-sub', tr('按关键词定期检索 Crossref 近 30 天公开论文并汇总到此视图', 'Periodically checks Crossref for recent papers on your topic'));
    bannerInfo.append(bannerTitleRow, bannerSub);
    const scheduleBtn = button(tr('定时设置', 'Schedules'), 'planner-pill-btn', wrapSafe(async () => {
      if (typeof schedulesDrawer === 'function') await schedulesDrawer();
    }));
    banner.append(bannerInfo, scheduleBtn);

    // Always-accessible topic input + run button
    const topicCard = element('section', 'planner-card planner-topic-card');
    const topicRow = element('div', 'planner-topic-row');
    topicRow.append(topicField);
    if (runBtn) topicRow.append(runBtn);
    topicCard.append(topicRow);
    if (helpNode) {
      helpNode.className = 'planner-help';
      topicCard.append(helpNode);
    }

    // Filter pills
    const filterBar = element('div', 'planner-filter-tabs');
    filterBar.setAttribute('role', 'tablist');
    filterBar.setAttribute('aria-label', tr('筛选论文', 'Filter papers'));

    // Status message (e.g. "no new papers in last 30 days" while older notes exist)
    const statusBanner = element('div', 'planner-paper-status');
    statusBanner.hidden = true;

    // Paper cards stack
    const paperStack = element('div', 'planner-paper-stack');

    // Collapsible raw digest editor
    const rawDetails = makeDetails(tr('查看或手动编辑原始记录', 'View or edit raw digest'), false);
    const rawWrap = element('div', 'planner-raw-wrap');
    rawWrap.append(digestField);
    rawDetails.body.append(rawWrap);

    shell.append(banner, topicCard, filterBar, statusBanner, paperStack, rawDetails.box);
    view.replaceChildren(shell);

    const state = {
      kind: 'papers',
      shell,
      filterBar,
      statusBanner,
      paperStack,
      rawDetails,
      filter: 'all',
      expandedDoi: null,
      askingDoi: null,
      lastSig: ''
    };
    viewStates.set(view, state);

    shell.addEventListener('input', event => {
      if (event.target?.dataset?.key === 'node.digest') {
        refreshPapers(app, state);
      }
    });

    refreshPapers(app, state);
  }

  function refreshPapers(app, state) {
    const { papers, unparsedBlocks } = collectPapers(app);
    const enriched = papers.map(paper => ({ ...paper, ...readPaperFlags(app, paper.doi) }));

    const counts = {
      all: enriched.length,
      unread: enriched.filter(p => !p.read).length,
      read: enriched.filter(p => p.read).length,
      saved: enriched.filter(p => p.saved).length
    };

    const sig = JSON.stringify([
      state.filter,
      state.expandedDoi,
      state.askingDoi,
      typeof locale !== 'undefined' ? locale : '',
      enriched.map(p => [p.doi, p.title, p.date, p.venue, p.topic, p.read ? 1 : 0, p.saved ? 1 : 0]),
      unparsedBlocks.map(b => b.text)
    ]);
    if (sig === state.lastSig) return;
    state.lastSig = sig;

    // Filter tabs
    const filters = [
      ['all', tr(`全部 (${counts.all})`, `All (${counts.all})`)],
      ['unread', tr(`未读 (${counts.unread})`, `Unread (${counts.unread})`)],
      ['read', tr(`已读 (${counts.read})`, `Read (${counts.read})`)],
      ['saved', tr(`已收藏 (${counts.saved})`, `Saved (${counts.saved})`)]
    ];
    state.filterBar.hidden = counts.all === 0;
    state.filterBar.replaceChildren(...filters.map(([id, label]) => {
      const active = state.filter === id;
      const tab = button(label, 'planner-filter-tab' + (active ? ' active' : ''), () => {
        if (state.filter === id) return;
        state.filter = id;
        state.lastSig = '';
        refreshPapers(app, state);
      });
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(active));
      return tab;
    }));

    // Handle unparsed blocks cleanly
    const uniqueUnparsed = [];
    const seenRaw = new Set();
    for (const blk of unparsedBlocks) {
      if (!seenRaw.has(blk.text)) {
        seenRaw.add(blk.text);
        uniqueUnparsed.push(blk);
      }
    }

    const shortStatusOnly = counts.all > 0 && uniqueUnparsed.length === 1 && uniqueUnparsed[0].text.length <= 160 && !uniqueUnparsed[0].text.includes('\n');
    state.statusBanner.hidden = !shortStatusOnly;
    if (shortStatusOnly) state.statusBanner.textContent = uniqueUnparsed[0].text;

    const visible = enriched.filter(p => {
      if (state.filter === 'unread') return !p.read;
      if (state.filter === 'read') return p.read;
      if (state.filter === 'saved') return p.saved;
      return true;
    });

    const cards = [];

    for (const paper of visible) {
      const expanded = state.expandedDoi === paper.doi;
      const card = element('article', 'planner-paper-card' + (paper.read ? ' is-read' : ''));

      const head = element('div', 'planner-paper-head');
      const headMain = element('div', 'planner-paper-head-main');

      const tagRow = element('div', 'planner-tag-row');
      const tagLabel = paper.topic || paper.venue || tr('论文', 'Paper');
      tagRow.append(element('span', 'planner-tag', tagLabel));
      if (paper.read) tagRow.append(element('span', 'planner-read-badge', tr('已读', 'Read')));
      headMain.append(tagRow);

      headMain.append(element('div', 'planner-paper-title', paper.title));

      const meta = element('div', 'planner-paper-meta');
      if (paper.date) meta.append(element('span', '', paper.date));
      if (paper.venue) meta.append(element('span', '', paper.venue));
      if (meta.childElementCount) headMain.append(meta);

      const saveBtn = button('', 'planner-icon-btn', wrapSafe(async () => {
        const nextSaved = !paper.saved;
        await writePaperFlags(app, paper.doi, { read: paper.read, saved: nextSaved });
        state.lastSig = '';
        refreshPapers(app, state);
      }));
      saveBtn.setAttribute('aria-pressed', String(paper.saved));
      saveBtn.setAttribute('aria-label', paper.saved ? tr('取消收藏', 'Remove bookmark') : tr('收藏论文', 'Bookmark paper'));
      saveBtn.append(iconBookmark(paper.saved));

      head.append(headMain, saveBtn);
      card.append(head);

      if (expanded) {
        const detail = element('div', 'planner-paper-detail');
        const addRow = (label, val, mono) => {
          if (!val) return;
          const row = element('div', 'planner-detail-row');
          row.append(
            element('span', 'planner-detail-label', label),
            element('span', mono ? 'planner-detail-doi' : 'planner-detail-val', val)
          );
          detail.append(row);
        };
        addRow(tr('来源期刊', 'Venue'), paper.venue, false);
        addRow(tr('发布日期', 'Date'), paper.date, false);
        addRow(tr('检索主题', 'Topic'), paper.topic, false);
        addRow(tr('入选原因', 'Why this paper'), paperReason(paper.topic, paper.title), false);
        addRow('DOI', paper.doi, true);

        const safeUrl = safeHttpsUrl(paper.url);
        if (safeUrl) {
          const link = element('a', 'planner-source-link', tr('打开论文原文', 'Open source link'));
          link.href = safeUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.append(iconChevron());
          detail.append(link);
        }
        card.append(detail);
      }

      const actions = element('div', 'planner-paper-actions');
      const left = element('div', 'planner-paper-actions-left');

      const detailBtn = button(
        expanded ? tr('收起详情', 'Hide details') : tr('查看详情', 'Details'),
        'planner-pill-btn',
        () => {
          state.expandedDoi = expanded ? null : paper.doi;
          state.lastSig = '';
          refreshPapers(app, state);
        }
      );
      detailBtn.setAttribute('aria-expanded', String(expanded));

      const readBtn = button(
        paper.read ? tr('标为未读', 'Mark unread') : tr('标为已读', 'Mark read'),
        'planner-btn-ghost',
        wrapSafe(async () => {
          const nextRead = !paper.read;
          await writePaperFlags(app, paper.doi, { read: nextRead, saved: paper.saved });
          state.lastSig = '';
          refreshPapers(app, state);
        })
      );

      left.append(detailBtn, readBtn);

      const askBtn = button(tr('带回对话追问', 'Ask in chat'), 'planner-link-btn', wrapSafe(async () => {
        const prompt = [
          tr('请结合这篇论文的标题、来源和链接，帮我梳理它可能的研究问题、阅读重点以及需要核查的要点，不要编造未读取的正文细节：', 'Based on this paper title, venue, and link, outline likely research questions and what to check when reading, without inventing unread details:'),
          paper.title,
          [paper.date, paper.venue].filter(Boolean).join('  '),
          paper.url
        ].filter(Boolean).join('\n');

        if (typeof ask === 'function' && typeof current !== 'undefined' && current?.id === app.id) {
          state.askingDoi = paper.doi;
          askBtn.disabled = true;
          try {
            await ask(prompt, { paper: { title: paper.title, doi: paper.doi, url: paper.url, venue: paper.venue, date: paper.date, topic: paper.topic } }, undefined, true);
          } finally {
            state.askingDoi = null;
            askBtn.disabled = false;
          }
        } else {
          focusComposer(prompt);
        }
      }));
      askBtn.disabled = state.askingDoi === paper.doi;
      askBtn.append(iconChevron());

      actions.append(left, askBtn);
      card.append(actions);
      cards.push(card);
    }

    // Fallback cards for non-standard text so no real data is ever dropped
    if (!shortStatusOnly && uniqueUnparsed.length) {
      for (const blk of uniqueUnparsed) {
        const rawCard = element('article', 'planner-card');
        if (blk.source) rawCard.append(element('div', 'planner-notes-title', blk.source));
        rawCard.append(element('div', 'planner-raw-prose', blk.text));
        cards.push(rawCard);
      }
    }

    if (!cards.length) {
      const msg = counts.all === 0
        ? tr('输入关键词后点击上方按钮，即可从 Crossref 获取近 30 天的新论文。', 'Enter keywords above and run a search to collect recent Crossref papers.')
        : tr('当前筛选下没有论文。', 'No papers match this filter.');
      cards.push(element('div', 'planner-empty', msg));
    }

    state.paperStack.replaceChildren(...cards);
  }

  function decoratePlanner(app) {
    if (!app?.view) return;
    const existing = viewStates.get(app.view);
    if (existing && app.view.contains(existing.shell)) {
      refreshPlanner(app);
      return;
    }
    if (isTravelApp(app)) {
      decorateTravel(app);
    } else if (isPaperApp(app)) {
      decoratePapers(app);
    }
  }

  function refreshPlanner(app) {
    if (!app?.view) return;
    const state = viewStates.get(app.view);
    if (!state || !app.view.contains(state.shell)) {
      decoratePlanner(app);
      return;
    }
    if (state.kind === 'travel') refreshTravel(app, state);
    else if (state.kind === 'papers') refreshPapers(app, state);
  }

  return { decoratePlanner, refreshPlanner, tripCover, chatDay, adjustDay, paperReason };
})();

function decoratePlanner(app) { return plannerApi.decoratePlanner(app); }
function refreshPlanner(app) { return plannerApi.refreshPlanner(app); }
function tripCover(compact) { return plannerApi.tripCover(compact); }
