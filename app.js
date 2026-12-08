/* 小葉 AI 校園助理 —— 原型 v2 互動邏輯（純前端、無依賴、可離線演示） */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const chatScroll = $('#chatScroll');
  const input = $('#msgInput');
  const workOrderKey = 'xiaoye.workorders.v2';

  /* ── 小工具 ─────────────────────────── */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const pad2 = (n) => String(n).padStart(2, '0');
  const nowStamp = () => {
    const d = new Date();
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
  };

  function loadOrders() {
    try {
      const list = JSON.parse(localStorage.getItem(workOrderKey) || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }
  function saveOrders(list) {
    try { localStorage.setItem(workOrderKey, JSON.stringify(list)); } catch { /* 無痕模式等情況 */ }
  }
  // 第一次開啟時帶入示範歷史工單（讓看板一開就有資料）
  function ensureSeed() {
    try {
      if (localStorage.getItem('xiaoye.seeded') === '1') return;
      if (!loadOrders().length && typeof SEED_ORDERS !== 'undefined') {
        saveOrders(SEED_ORDERS.map((o) => ({ ...o })));
      }
      localStorage.setItem('xiaoye.seeded', '1');
    } catch { /* localStorage 不可用時略過 */ }
  }

  function seatsOf(room) {
    const n = parseInt(String(room).replace(/\D/g, ''), 10) || 1;
    const base = { A: 55, B: 50, C: 45, D: 40, L: 30 }[room[0]] || 40;
    return base + (n % 10) * 4;
  }
  function buildingName(id) {
    const b = BUILDINGS.find((x) => x.id === id);
    return b ? b.name : id;
  }

  /* ── 今日概況 ───────────────────────── */
  function greeting() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 12) return '早安';
    if (h < 18) return '午安';
    return '晚安';
  }
  function renderToday() {
    const next = MY_SCHEDULE[0];
    const anns = ANNOUNCEMENTS.map((a) => `
      <div class="item"><span class="tag ${esc(a.tag)}">${esc(a.tag)}</span><span>${esc(a.title)}</span></div>`).join('');
    $('#todayCard').innerHTML = `
      <div>
        <h2>${greeting()}，同學 👋</h2>
        <div class="hello">${WEEKDAYS[DEMO_NOW.weekday]}｜第 ${DEMO_NOW.period + 1} 節後就是你的下一堂課</div>
        <div class="next">
          <div class="ico">📚</div>
          <div><b>下一節：${esc(next.name)}</b><span>${esc(next.section)}｜${esc(next.room)}｜${esc(next.teacher)}</span></div>
        </div>
      </div>
      <div class="ann">${anns}</div>
      <div class="insight-box" id="insightBox"></div>`;
    renderInsight();
  }

  function renderInsight() {
    const box = $('#insightBox');
    if (!box) return;
    const list = loadOrders();
    const pendingHi = list.filter((o) => o.urgency === '高' && o.status !== '已完成');
    const cats = {};
    list.forEach((o) => { cats[o.cat] = (cats[o.cat] || 0) + 1; });
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
    let text;
    if (pendingHi.length) {
      text = `有 <b>${pendingHi.length}</b> 件高優先級待處理：${pendingHi.map((o) => esc(o.cat)).join('、')}，已在行政看板置頂。`;
    } else if (top && top[1] >= 2) {
      text = `「${esc(top[0])}」近期出現 <b>${top[1]}</b> 次，建議安排一次樓層巡檢。`;
    } else {
      text = '目前沒有異常。小葉會持續盯著工單，一有重複故障就主動提醒你。';
    }
    box.innerHTML = `<span class="ai-badge">AI 洞察</span><span>${text}</span>`;
  }

  /* ── 聊天渲染 ───────────────────────── */
  function appendMsg(role, html) {
    const wrap = document.createElement('div');
    wrap.className = 'msg' + (role === 'me' ? ' me' : '');
    wrap.innerHTML = `
      <div class="who">${role === 'me' ? '🙋' : '🌿'}</div>
      <div class="bubble">${html}</div>`;
    chatScroll.appendChild(wrap);
    chatScroll.scrollTop = chatScroll.scrollHeight;
    return wrap;
  }

  function appendChips(chips) {
    const box = document.createElement('div');
    box.className = 'chips';
    box.innerHTML = chips.map((c) => `<button class="chip">${esc(c)}</button>`).join('');
    chatScroll.appendChild(box);
    chatScroll.scrollTop = chatScroll.scrollHeight;
  }

  function typingText(html) {
    const el = appendMsg('bot', '<span style="opacity:.55">小葉正在想…</span>');
    return new Promise((resolve) => {
      setTimeout(() => {
        el.querySelector('.bubble').innerHTML = html;
        chatScroll.scrollTop = chatScroll.scrollHeight;
        resolve();
      }, 380);
    });
  }

  /* ── 時間解析 ───────────────────────── */
  function hourToPeriod(h) {
    if (h <= 8) return 0;
    if (h <= 9) return 1;
    if (h <= 10) return 2;
    if (h <= 12) return 3;
    if (h <= 13) return 4;
    if (h <= 14) return 5;
    if (h <= 15) return 6;
    return 7;
  }

  function parseAsk(text) {
    let dayOff = 0;
    if (/後天/.test(text)) dayOff = 2;
    else if (/明天|明日/.test(text)) dayOff = 1;
    const wd = (DEMO_NOW.weekday + dayOff) % 7;

    let start = DEMO_NOW.period;
    let len = 2;

    const mPeriod = text.match(/第\s*([1-8])\s*節/);
    const mHour = text.match(/(上午|早上|中午|下午|晚上)?\s*(\d{1,2})\s*[點]/);
    if (mPeriod) {
      start = parseInt(mPeriod[1], 10) - 1;
    } else if (mHour) {
      let hour = parseInt(mHour[2], 10);
      const ap = mHour[1];
      if ((ap === '下午' || ap === '晚上') && hour < 12) hour += 12;
      start = hourToPeriod(hour);
    } else if (/下午/.test(text)) {
      start = 4;
    } else if (/上午|早上/.test(text)) {
      start = 0;
    } else if (/中午/.test(text)) {
      start = 3;
    } else if (/晚上/.test(text)) {
      start = 7;
    }

    const mLen = text.match(/([1-4一二三四兩])\s*(節|小時)/);
    if (mLen) {
      const map = { '1': 1, '一': 1, '2': 2, '二': 2, '兩': 2, '3': 3, '三': 3, '4': 4, '四': 4 };
      len = map[mLen[1]] || 2;
    }

    start = Math.max(0, Math.min(7, start));
    len = Math.max(1, Math.min(8 - start, len));
    return { wd, start, len, dayOff };
  }

  function findFreeRooms(wd, start, len) {
    const out = [];
    for (const b of BUILDINGS) {
      for (const room of b.rooms) {
        let free = true;
        for (let p = start; p < start + len; p++) {
          if (OCCUPIED.has(`${room}|${wd}|${p}`)) { free = false; break; }
        }
        if (free) out.push({ room, building: b.name, buildingId: b.id, seats: seatsOf(room) });
      }
    }
    return out.sort((a, z) => z.seats - a.seats);
  }

  function fmtRange(start, len) {
    const a = PERIODS[start], b = PERIODS[start + len - 1];
    return len === 1 ? `${a.label} ${a.time}` : `${a.label}–${b.label} ${a.time.split('–')[0]}–${b.time.split('–')[1]}`;
  }

  /* ── 意圖 ───────────────────────────── */
  function classify(text) {
    if (/報修|維修|壞|漏水|不冷|不亮|故障|跳電|停電|卡住|壞掉/.test(text)) return 'repair';
    if (/教室|自習|沒課|空|讀書|座位/.test(text)) return 'rooms';
    if (/幾點|開放|時間|營業|開到|休館|圖書館|體育館|餐廳|影印|諮商/.test(text)) return 'hours';
    return 'faq';
  }

  function matchFacility(text) {
    return FACILITIES.find((f) => text.includes(f.name) ||
      (f.key === 'library' && /圖書/.test(text)) ||
      (f.key === 'gym' && /體育/.test(text)) ||
      (f.key === 'cafe' && /餐廳|吃飯|午餐|晚餐/.test(text)) ||
      (f.key === 'copy' && /影印|列印|打印/.test(text)) ||
      (f.key === 'counsel' && /諮商|心理/.test(text)) ||
      (f.key === 'dorm' && /宿舍/.test(text)));
  }

  function matchFaq(text) {
    return FAQ.find((f) => f.keys.some((k) => text.includes(k)));
  }

  /* ── 報修 AI 分類 ───────────────────── */
  function classifyRepair(desc) {
    let best = { cat: '其他', emoji: '🔧', conf: 0.5 };
    for (const r of REPAIR_RULES) {
      const hits = r.pats.filter((p) => desc.includes(p)).length;
      if (hits > 0) {
        const conf = Math.min(0.99, r.w + (hits - 1) * 0.01);
        if (conf > best.conf) best = { cat: r.cat, emoji: r.emoji, conf };
      }
    }
    return best;
  }

  function urgencyOf(cat, desc) {
    if (URGENT_PATS.some((p) => desc.includes(p)) || cat === '電梯') return '高';
    if (['冷氣', '水電', '網路'].includes(cat)) return '中';
    return '低';
  }

  /* ── 回覆邏輯 ───────────────────────── */
  async function respond(text) {
    const kind = classify(text);

    if (kind === 'rooms') {
      const { wd, start, len } = parseAsk(text);
      const rooms = findFreeRooms(wd, start, len);
      const dayLabel = WEEKDAYS[wd];
      if (!rooms.length) {
        await typingText(`我查了 <b>${dayLabel} ${fmtRange(start, len)}</b>，這個時段每間教室都有課耶。要不要我換個時段再找？`);
        appendChips(['明天上午有空教室嗎', '後天下午有空教室嗎']);
        return;
      }
      const top = rooms.slice(0, 8);
      const cards = top.map((r) => `
        <div class="room">
          <b>${esc(r.room)}</b>
          <span>${esc(r.building)}</span>
          <span class="seat">約 ${r.seats} 席</span>
        </div>`).join('');
      await typingText(`
        <div><b>${dayLabel} ${esc(fmtRange(start, len))}</b> 有空教室，這幾間最適合自習：</div>
        <div class="res-card">
          <h4>🏫 可自習教室（共 ${rooms.length} 間）</h4>
          <div class="room-list">${cards}</div>
        </div>
        <div style="font-size:12.5px;color:#5a6b85;margin-top:8px">※ 座位數為示範資料，實際以現場為準。</div>
        <div style="margin-top:10px"><button type="button" class="btn ghost small map-link" data-room="${esc(top[0].room)}" data-b="${esc(top[0].buildingId)}">🗺️ 在地圖上看</button></div>`);
      return;
    }

    if (kind === 'hours') {
      const f = matchFacility(text);
      if (f) {
        await typingText(`
          <b>${esc(f.name)}</b> 開放時間：<br>
          🕒 ${esc(f.hours)}${f.note ? `<br><span style="color:#5a6b85;font-size:13px">※ ${esc(f.note)}</span>` : ''}
        `);
        return;
      }
      await typingText('我幫你查到這些設施的時間，想看哪一個？');
      appendChips(FACILITIES.map((x) => x.name + '幾點開'));
      return;
    }

    if (kind === 'repair') {
      await typingText('沒問題，我幫你開一張報修單 —— 拍張照、補一句話就好，AI 會自動判斷類別與優先級。');
      openRepair(text);
      return;
    }

    const faq = matchFaq(text);
    if (faq) {
      await typingText(`<b>${esc(faq.q)}</b><br>${esc(faq.a)}`);
      appendChips(['我要報修', '明天下午有空教室嗎', '圖書館幾點開']);
      return;
    }

    await typingText(`
      這個問題我還沒內建答案，不過你可以試試：
      <div class="res-card">
        <div style="font-size:13.5px;line-height:1.9">
          🏫 「明天下午有空教室嗎」<br>
          🔧 「教室冷氣壞了」<br>
          🕒 「圖書館幾點開」<br>
          📋 「怎麼請假／選課／查成績」
        </div>
      </div>`);
    appendChips(['明天下午有空教室嗎', '我要報修', '圖書館幾點開', '怎麼請假']);
  }

  async function send(text) {
    text = (text || '').trim();
    if (!text) return;
    appendMsg('me', esc(text));
    input.value = '';
    await respond(text);
  }

  /* ── 報修彈窗 ───────────────────────── */
  const mask = $('#repairMask');
  const form = $('#repairForm');
  let photoData = '';

  function fillBuildingSelect() {
    const sel = $('#rpBuilding');
    sel.innerHTML = BUILDINGS.map((b) => `<option value="${b.id}">${b.name}</option>`).join('');
    syncRooms();
  }
  function syncRooms() {
    const b = BUILDINGS.find((x) => x.id === $('#rpBuilding').value) || BUILDINGS[0];
    $('#rpRoom').innerHTML = b.rooms.map((r) => `<option>${r}</option>`).join('');
  }

  function resetUpload() {
    photoData = '';
    $('#uploadBox').innerHTML = '📷 點一下拍／選一張照片（選填）';
  }

  function compressAndPreview(file) {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 480;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      photoData = c.toDataURL('image/jpeg', 0.72);
      $('#uploadBox').innerHTML = `<img src="${photoData}" alt="現場照片"><div>已加入照片，可重新選擇</div>`;
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function openRepair(prefillDesc) {
    form.reset();
    fillBuildingSelect();
    resetUpload();
    const cleaned = (prefillDesc || '').replace(/報修|維修/g, '').trim();
    $('#rpDesc').value = /^我(要|想)?$/.test(cleaned) ? '' : cleaned;
    mask.classList.add('on');
    setTimeout(() => $('#rpDesc').focus(), 60);
  }
  function closeRepair() { mask.classList.remove('on'); }

  $('#rpBuilding').addEventListener('change', syncRooms);
  $('#repairCancel').addEventListener('click', closeRepair);
  mask.addEventListener('click', (e) => { if (e.target === mask) closeRepair(); });

  $('#uploadBox').addEventListener('click', () => $('#rpPhoto').click());
  $('#rpPhoto').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) compressAndPreview(f);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const room = $('#rpRoom').value;
    const desc = $('#rpDesc').value.trim();
    if (!desc) { $('#rpDesc').focus(); return; }

    const ai = classifyRepair(desc);
    const urgency = urgencyOf(ai.cat, desc);

    const id = `WT-${nowStamp()}-${String(Math.floor(Math.random() * 900) + 100)}`;
    const order = {
      id, room, building: buildingName(room[0]), cat: ai.cat, emoji: ai.emoji,
      conf: ai.conf, desc, urgency, status: '待處理',
      time: new Date().toLocaleString('zh-TW', { hour12: false }),
      photo: photoData,
    };
    const prior = loadOrders().filter((x) => x.building === order.building && x.cat === order.cat).length;
    const list = loadOrders();
    list.unshift(order);
    saveOrders(list);
    closeRepair();

    const hotspotTip = prior >= 1
      ? `<div class="row" style="color:#b97708;font-size:12.5px;margin-top:6px">⚠️ 這是 ${esc(order.building)} 近期第 ${prior + 1} 次「${esc(ai.cat)}」報修，已標記為熱區。</div>`
      : '';

    await typingText(`
      <div class="wo-receipt">
        <div class="head">✅ 報修單已送出</div>
        <div class="row">工單號：<b>${esc(id)}</b></div>
        <div class="row">位置：${esc(order.building)} ${esc(room)}</div>
        <div class="row">AI 判斷：${ai.emoji} <b>${esc(ai.cat)}</b><span class="ai-tag">AI</span> <span class="conf">信心度 ${Math.round(ai.conf * 100)}%</span></div>
        <div class="row">優先級：<b style="color:${urgency === '高' ? '#e5484d' : urgency === '中' ? '#b97708' : '#087f5b'}">${urgency}</b></div>
        <div class="row" style="font-size:12.5px;color:#5a6b85;margin-top:6px">維修人員會依優先級處理，狀態可到「行政看板」追蹤。</div>
        ${hotspotTip}
      </div>`);
    appendChips(['去行政看板看看', '再報一筆']);
    refreshBoard();
  });

  /* ── 校園地圖 ───────────────────────── */
  const mapState = { building: 'A', mode: 'view', highlight: null, onPick: null };
  const mapMask = $('#mapMask');

  const floorOf = (room) => {
    const m = String(room).match(/^[A-Z](\d)/);
    return m ? Number(m[1]) : 1;
  };
  const isFreeNow = (room) => !OCCUPIED.has(`${room}|${DEMO_NOW.weekday}|${DEMO_NOW.period}`);
  const roomFaults = (room) => loadOrders().filter((o) => o.room === room && o.status !== '已完成');

  function openMap(opts = {}) {
    mapState.building = opts.building || mapState.building;
    mapState.mode = opts.mode || 'view';
    mapState.highlight = opts.highlight || null;
    mapState.onPick = opts.onPick || null;
    mapMask.classList.add('on');
    renderMapTabs();
    renderMap();
    if (mapState.highlight) selectRoom(mapState.highlight, true);
    else $('#mapDetail').innerHTML = '點一間教室，看它的課表與狀態。';
    $('#mapFoot').textContent = mapState.mode === 'pick'
      ? '選一間教室，按「就選這間」帶回報修單。'
      : '※ 平面圖為示範配置，正式版可接校園 GIS。';
  }
  function closeMap() {
    mapMask.classList.remove('on');
    mapState.onPick = null;
  }

  function renderMapTabs() {
    $('#mapTabs').innerHTML = BUILDINGS.map((b) =>
      `<button type="button" data-b="${b.id}" class="${b.id === mapState.building ? 'on' : ''}">${esc(b.name)}</button>`).join('');
  }

  function renderMap() {
    const b = BUILDINGS.find((x) => x.id === mapState.building) || BUILDINGS[0];
    const byFloor = {};
    b.rooms.forEach((r) => { const f = floorOf(r); (byFloor[f] = byFloor[f] || []).push(r); });
    const floors = Object.keys(byFloor).sort((a, z) => z - a);
    $('#mapFloors').innerHTML = floors.map((f) => `
      <div class="floor-row">
        <div class="floor-label">${f}F</div>
        <div class="floor-cells">${byFloor[f].map((r) => cellHTML(r)).join('')}</div>
      </div>`).join('');
  }

  function cellHTML(room) {
    const faults = roomFaults(room);
    const free = isFreeNow(room);
    const cls = faults.length ? 'fault' : free ? 'free' : 'busy';
    const sel = mapState.highlight === room ? ' sel' : '';
    return `<div class="room-cell ${cls}${sel}" data-room="${esc(room)}">
      <b>${esc(room)}</b>
      <small>${faults.length ? `${faults.length} 件工單` : free ? '現在空堂' : '使用中'}</small>
    </div>`;
  }

  function selectRoom(room, keepHighlight) {
    if (!keepHighlight) {
      mapState.highlight = room;
      document.querySelectorAll('.room-cell').forEach((el) => el.classList.toggle('sel', el.dataset.room === room));
    }
    const b = BUILDINGS.find((x) => x.rooms.includes(room));
    const faults = roomFaults(room);
    const free = isFreeNow(room);
    $('#mapDetail').innerHTML = `
      <b>${esc(room)}</b>
      <div class="d-row" style="font-size:12px;color:#5a6b85">${esc(b ? b.name : '')}</div>
      <div class="d-row">樓層：${floorOf(room)}F　座位：約 ${seatsOf(room)} 席</div>
      <div class="d-row">此刻：${free ? '<b style="color:#0b7a4b">空堂，可自習</b>' : '使用中'}</div>
      ${faults.length ? `<div class="d-row">未完工單：${faults.length} 件<span class="d-tag">⚠ 熱區</span></div>
        <div class="d-row" style="font-size:12px;color:#5a6b85">${faults.map((f) => esc(`${f.cat}・${f.desc}`)).join('<br>')}</div>` : ''}
      ${mapState.mode === 'pick' ? '<div class="d-row" style="margin-top:10px"><button type="button" class="btn pri small" id="mapPickBtn">就選這間</button></div>' : ''}`;
  }

  mapMask.addEventListener('click', (e) => {
    if (e.target === mapMask) { closeMap(); return; }
    if (e.target.id === 'mapClose') { closeMap(); return; }
    const tab = e.target.closest('#mapTabs button');
    if (tab) {
      mapState.building = tab.dataset.b;
      mapState.highlight = null;
      renderMapTabs();
      renderMap();
      return;
    }
    const cell = e.target.closest('.room-cell');
    if (cell) { selectRoom(cell.dataset.room); return; }
    if (e.target.id === 'mapPickBtn') {
      const room = mapState.highlight;
      const cb = mapState.onPick;
      closeMap();
      if (cb && room) cb(room);
    }
  });

  /* ── AI 洞察報告 ─────────────────────── */
  const reportMask = $('#reportMask');
  let reportPlain = '';

  function buildReport() {
    const list = loadOrders();
    const total = list.length;
    if (!total) {
      return {
        html: '<p>目前沒有工單資料，先到學生端報修一筆，或按「清空示範資料」後再建立。</p>',
        text: '目前沒有工單資料。',
      };
    }
    const done = list.filter((o) => o.status === '已完成').length;
    const hiOpen = list.filter((o) => o.urgency === '高' && o.status !== '已完成');
    const rate = Math.round((done / total) * 100);

    const cats = {};
    list.forEach((o) => { cats[o.cat] = (cats[o.cat] || 0) + 1; });
    const catTop = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 3);

    const bld = {};
    list.forEach((o) => { bld[o.building] = (bld[o.building] || 0) + 1; });
    const bldTop = Object.entries(bld).sort((a, b) => b[1] - a[1]).slice(0, 2);

    const zone = {};
    list.forEach((o) => { const k = `${o.building}|${o.cat}`; zone[k] = (zone[k] || 0) + 1; });
    const zones = Object.entries(zone).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);

    const zoneHtml = zones.length
      ? `<ul>${zones.map(([k, n]) => {
        const [b, c] = k.split('|');
        return `<li><b>${esc(b)}｜${esc(c)}</b>：${n} 件，建議提前巡檢。</li>`;
      }).join('')}</ul>`
      : '<p>目前沒有同棟同類的重複故障，暫無熱區。</p>';

    const actions = [];
    if (hiOpen.length) actions.push(`先派工給 ${hiOpen.length} 件高優先級工單（${hiOpen.map((o) => o.room).join('、')}）。`);
    if (zones.length) {
      const [zb, zc] = zones[0][0].split('|');
      actions.push(`安排廠商巡檢 ${zb} 的 ${zc} 系統，避免再發生。`);
    }
    if (rate < 50) actions.push(`完成率僅 ${rate}%，建議檢視派工排程與人力。`);
    if (!actions.length) actions.push('維持目前節奏，持續觀察下一週資料。');

    const html = `
      <h4>一、整體</h4>
      <div class="rp-stat"><span>共 ${total} 件</span><span>已完成 ${done} 件</span><span>完成率 ${rate}%</span><span>高優先級未完成 ${hiOpen.length} 件</span></div>
      <p>示範資料涵蓋近 10 天，共 ${total} 件報修，其中 ${bldTop.map(([b, n]) => `${esc(b)} ${n} 件`).join('、')}。</p>
      <h4>二、類別與熱區</h4>
      <p>最常見類別：${catTop.map(([c, n]) => `${esc(c)}（${n} 件）`).join('、')}。</p>
      ${zoneHtml}
      <h4>三、建議動作</h4>
      <ol>${actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ol>
      <p style="font-size:12px;color:#5a6b85;margin-top:10px">※ 本報告由原型依現有工單資料即時生成；正式版可接 LLM 產生更長的分析。</p>`;

    const text = [
      `【小葉 AI 洞察報告】共 ${total} 件、完成 ${done} 件、完成率 ${rate}%、高優先級未完成 ${hiOpen.length} 件。`,
      `最常見類別：${catTop.map(([c, n]) => `${c}（${n} 件）`).join('、')}。`,
      zones.length ? `熱區：${zones.map(([k, n]) => `${k.replace('|', '｜')} ${n} 件`).join('；')}。` : '目前無熱區。',
      `建議：${actions.join(' ')}`,
    ].join('\n');

    return { html, text };
  }

  function openReport() {
    const r = buildReport();
    reportPlain = r.text;
    $('#reportBody').innerHTML = r.html;
    reportMask.classList.add('on');
  }
  function closeReport() { reportMask.classList.remove('on'); }

  reportMask.addEventListener('click', (e) => {
    if (e.target === reportMask || e.target.id === 'reportClose' || e.target.id === 'reportOk') closeReport();
  });
  $('#genReport').addEventListener('click', openReport);
  $('#reportCopy').addEventListener('click', async () => {
    const btn = $('#reportCopy');
    try {
      await navigator.clipboard.writeText(reportPlain);
      btn.textContent = '已複製 ✓';
    } catch {
      btn.textContent = '複製失敗，請手動選取';
    }
    setTimeout(() => { btn.textContent = '複製報告'; }, 1600);
  });

  $('#resetData').addEventListener('click', () => {
    if (!window.confirm('確定清空所有工單？（示範資料會一起清掉）')) return;
    saveOrders([]);
    refreshBoard();
  });

  $('#rpPickMap').addEventListener('click', () => {
    openMap({
      mode: 'pick',
      building: $('#rpBuilding').value,
      onPick: (room) => {
        $('#rpBuilding').value = room[0];
        syncRooms();
        $('#rpRoom').value = room;
      },
    });
  });

  /* ── 行政看板 ───────────────────────── */
  const urgencyRank = { '高': 0, '中': 1, '低': 2 };
  const urgencyCls = { '高': 'hi', '中': 'mid', '低': 'lo' };

  function advanceStatus(id) {
    const list = loadOrders();
    const o = list.find((x) => x.id === id);
    if (!o) return;
    const before = o.status || '待處理';
    o.status = before === '待處理' ? '處理中' : before === '處理中' ? '已完成' : '待處理';
    saveOrders(list);
    refreshBoard();
    appendMsg('bot', `📩 工單 <b>${esc(id)}</b> 狀態更新：${esc(before)} → <b>${esc(o.status)}</b>`);
    appendChips(['去行政看板看看']);
  }

  function renderCharts(list) {
    const cats = {};
    list.forEach((o) => { cats[o.cat] = (cats[o.cat] || 0) + 1; });
    const max = Math.max(1, ...Object.values(cats));
    const entries = Object.entries(cats).sort((a, b) => b[1] - a[1]);
    $('#catChart').innerHTML = entries.length ? entries.map(([c, n]) => `
      <div class="bar-row">
        <span class="name">${esc(c)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${(n / max) * 100}%;background:${CAT_COLORS[c] || '#94a3b8'}"></div></div>
        <span class="val">${n}</span>
      </div>`).join('') : '<div class="empty" style="padding:18px">尚無資料</div>';

    const bs = {};
    list.forEach((o) => { const b = o.building || '其他'; bs[b] = (bs[b] || 0) + 1; });
    const rank = Object.entries(bs).sort((a, b) => b[1] - a[1]);
    $('#rankList').innerHTML = rank.length ? rank.map(([b, n], i) => `
      <div class="rank-row">
        <span class="rk ${i === 0 ? 'top' : ''}">${i + 1}</span>
        <span class="nm">${esc(b)}</span>
        <span class="ct">${n} 件</span>
      </div>`).join('') : '<div class="empty" style="padding:18px">尚無資料</div>';
  }

  function refreshBoard() {
    const list = loadOrders();
    const open = list.filter((o) => o.status === '待處理');
    const doing = list.filter((o) => o.status === '處理中');
    const done = list.filter((o) => o.status === '已完成');
    const hi = list.filter((o) => o.urgency === '高' && o.status !== '已完成');

    $('#stTotal').textContent = list.length;
    $('#stOpen').textContent = open.length;
    $('#stDoing').textContent = doing.length;
    $('#stDone').textContent = done.length;
    $('#stHi').textContent = hi.length;

    renderCharts(list);

    const body = $('#woBody');
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="7"><div class="empty">目前沒有工單。到「學生端」說一句「教室冷氣壞了」就會出現。</div></td></tr>`;
      return;
    }
    const sorted = [...list].sort((a, b) => (urgencyRank[a.urgency] - urgencyRank[b.urgency]) || (a.status === '已完成' ? 1 : 0));
    body.innerHTML = sorted.map((o) => {
      const cls = o.status === '已完成' ? 'done' : o.status === '處理中' ? 'doing' : '';
      return `
      <tr>
        <td><b>${esc(o.id)}</b></td>
        <td>${esc(o.building)}<br><span style="color:#5a6b85">${esc(o.room)}</span></td>
        <td>${o.emoji || ''} ${esc(o.cat)}</td>
        <td style="max-width:210px">${esc(o.desc)}</td>
        <td><span class="tag ${urgencyCls[o.urgency] || 'mid'}">${esc(o.urgency)}</span></td>
        <td><button class="status-btn ${cls}" data-id="${esc(o.id)}">${esc(o.status || '待處理')}</button></td>
        <td>${o.photo ? `<img class="thumb" src="${o.photo}" alt="照片">` : '<span style="color:#b6c1d4">—</span>'}</td>
      </tr>`;
    }).join('');
    renderInsight();
  }

  /* ── 分頁切換 ───────────────────────── */
  function setView(view) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.view === view));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.dataset.panel === view));
    if (view === 'board') refreshBoard();
  }
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => setView(t.dataset.view));
  });

  /* ── 事件綁定 ───────────────────────── */
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(input.value); });
  $('#sendBtn').addEventListener('click', () => send(input.value));

  document.addEventListener('click', (e) => {
    const statusBtn = e.target.closest('.status-btn');
    if (statusBtn) { advanceStatus(statusBtn.dataset.id); return; }

    const mapLink = e.target.closest('.map-link');
    if (mapLink) {
      appendMsg('me', '在地圖上看');
      openMap({ building: mapLink.dataset.b || 'A', highlight: mapLink.dataset.room });
      return;
    }

    const chip = e.target.closest('.chip');
    if (!chip) return;
    const t = (chip.textContent || '').trim();
    if (t === '去行政看板看看') { appendMsg('me', esc(t)); setView('board'); return; }
    if (t === '再報一筆') { appendMsg('me', esc(t)); openRepair(''); return; }
    send(t);
  });

  /* ── 語音輸入 ───────────────────────── */
  let recognition = null;
  let listening = false;
  function initVoice() {
    const mic = $('#micBtn');
    if (!mic) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { mic.style.display = 'none'; return; }
    recognition = new SR();
    recognition.lang = 'zh-TW';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onstart = () => {
      listening = true; mic.classList.add('listening'); mic.textContent = '⏹';
    };
    recognition.onend = () => {
      listening = false; mic.classList.remove('listening'); mic.textContent = '🎤';
    };
    recognition.onerror = (e) => {
      listening = false; mic.classList.remove('listening'); mic.textContent = '🎤';
      if (e.error === 'not-allowed') {
        appendMsg('bot', '麥克風被瀏覽器擋住了，請允許麥克風，或直接用打的也一樣快。');
      }
    };
    recognition.onresult = (e) => {
      const t = (e.results[0][0].transcript || '').replace(/[。？！\s]+$/, '').trim();
      if (t) send(t);
    };
    mic.addEventListener('click', () => {
      if (listening) { recognition.stop(); return; }
      try { recognition.start(); } catch { /* 已在啟動中 */ }
    });
  }

  /* ── 開場 ───────────────────────────── */
  function init() {
    ensureSeed();
    renderToday();
    initVoice();
    if (window.innerWidth < 600) {
      $('#msgInput').placeholder = '試試：教室冷氣壞了';
    }
    refreshBoard();
    appendMsg('bot', `
      <div>嗨，我是 <b>小葉</b> 🌿 你的校園助理。</div>
      <div style="margin-top:6px">找空教室、報修、查開放時間、問行政流程 —— 一句話就好。</div>`);
    appendChips(['明天下午有空教室嗎', '我要報修', '圖書館幾點開', '怎麼請假']);
  }

  init();
})();
