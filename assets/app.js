/* 志愿者服务安排表生成器 —— 界面逻辑 */
(function () {
  'use strict';

  var SB = window.SheetBuilder;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- 默认设置 ---------------- */

  var OLD_TPL = '{year}年{month}月{venue}志愿者服务安排表';

  function rangeNames(prefix, n) {
    var out = [];
    for (var i = 1; i <= n; i++) out.push(prefix + i + '班');
    return out;
  }

  var DEFAULT_SETTINGS = {
    venueShort: '淞沪馆',
    venueFull: '淞沪馆（吴淞口路813号上海淞沪抗战纪念公园内）',
    duration: '4小时（6学时）',
    titleTpl: '{months}{venue}志愿者服务安排表',
    amTime: '8:30-12:00',
    amCount: 4,
    pmTime: '12:30-16:00',
    pmCount: 5,
    defaultQuota: 4,
    groups: [
      { label: '高一', list: rangeNames('高一', 13) },
      { label: '高二', list: rangeNames('高二', 12) }
    ]
  };

  /* ---------------- 存储 ---------------- */

  var STORE_KEY = 'volunteer-sheet-tool.v1';
  var memStore = null;

  function readStore() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return memStore;
    }
  }

  function writeStore(obj) {
    memStore = obj;
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(obj));
    } catch (e) { /* 隐私模式 / file:// 受限时退回内存 */ }
  }

  /* ---------------- 状态 ---------------- */

  var today = new Date();
  var settings = Object.assign({}, DEFAULT_SETTINGS);
  var state = {
    step: 1,
    year: today.getFullYear(),
    month: today.getMonth() + 1,
    title: '',
    titleDirty: false,
    dates: {},          // 'YYYY-MM-DD' -> {y,m,d}
    picked: [],         // 参与轮换的班级名（有序）
    start: '',          // 起始班级
    quotas: {},         // 班级名 -> 岗位数
    calY: today.getFullYear(),
    calM: today.getMonth() + 1,
    msYear: today.getFullYear()    // 「月份多选条」显示的年份
  };

  /* ---------------- 小工具 ---------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = ''; }, 2200);
  }

  function daysInMonth(y, m) { return SB.daysInMonth(y, m); }

  function sortedDates() {
    var arr = Object.keys(state.dates).map(function (k) { return state.dates[k]; });
    return arr.sort(function (a, b) {
      return (a.y * 10000 + a.m * 100 + a.d) - (b.y * 10000 + b.m * 100 + b.d);
    });
  }

  function perDay() {
    return (parseInt(settings.amCount, 10) || 0) + (parseInt(settings.pmCount, 10) || 0);
  }

  /** 全部班级（两组拼接） */
  function allClasses() {
    var out = [];
    (settings.groups || []).forEach(function (g) { out = out.concat(g.list); });
    return out;
  }

  function groupOf(name) {
    var gs = settings.groups || [];
    for (var i = 0; i < gs.length; i++) {
      if (gs[i].list.indexOf(name) >= 0) return gs[i];
    }
    return null;
  }

  /** 已选日期 → 月份标签；还没选日期时用占位 */
  function monthsText() {
    var ds = sortedDates();
    return ds.length ? SB.monthsLabel(ds) : '20xx年x月';
  }

  /** 只有月份部分，如 "7月-8月" */
  function spanText() {
    var t = monthsText();
    if (!sortedDates().length) return 'x月';
    var m = /^(\d{4})年(.+)$/.exec(t);
    return m ? m[2] : t;
  }

  function firstDate() {
    var ds = sortedDates();
    return ds.length ? ds[0] : null;
  }

  function renderTitleTpl() {
    var tpl = settings.titleTpl || DEFAULT_SETTINGS.titleTpl;
    return tpl
      .replace(/\{months\}/g, monthsText())
      .replace(/\{span\}/g, spanText())
      .replace(/\{year\}/g, firstDate() ? firstDate().y : '20xx')
      .replace(/\{month\}/g, firstDate() ? firstDate().m : 'x')
      .replace(/\{venue\}/g, settings.venueShort || '');
  }

  function syncTitle(force) {
    if (force || !state.titleDirty) {
      state.title = renderTitleTpl();
    }
  }

  function saveState() {
    writeStore({
      settings: settings,
      state: {
        step: state.step, year: state.year, month: state.month,
        title: state.title, titleDirty: state.titleDirty,
        dates: state.dates, picked: state.picked, start: state.start,
        quotas: state.quotas, calY: state.calY, calM: state.calM,
        msYear: state.msYear
      }
    });
  }

  /* ---------------- 模型 ---------------- */

  function buildModel() {
    var classes = state.picked.map(function (name) {
      var q = state.quotas[name];
      if (q == null) q = settings.defaultQuota;
      return { name: name, quota: q };
    });
    return SB.buildModel({
      title: state.title,
      venue: settings.venueFull,
      duration: settings.duration,
      dates: sortedDates(),
      slots: {
        am: { time: settings.amTime, count: settings.amCount },
        pm: { time: settings.pmTime, count: settings.pmCount }
      },
      classes: classes,
      startClass: state.start || (state.picked[0] || '')
    });
  }

  /* ---------------- 初始化 ---------------- */

  function migrateSettings(raw) {
    var st = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    // 旧版只有一个 classes 数组，按「高一 / 高二」前缀拆成两组
    if ((!st.groups || !st.groups.length) && Array.isArray(raw && raw.classes)) {
      var g1 = [], g2 = [];
      raw.classes.forEach(function (n) {
        (/^高一/.test(n) ? g1 : g2).push(n);
      });
      st.groups = [
        { label: '高一', list: g1.length ? g1 : DEFAULT_SETTINGS.groups[0].list },
        { label: '高二', list: g2 }
      ];
      if (!g2.length) st.groups = [{ label: '班级', list: raw.classes }];
    }
    if (!Array.isArray(st.groups) || !st.groups.length) st.groups = DEFAULT_SETTINGS.groups;
    st.groups = st.groups.map(function (g, i) {
      return {
        label: (g && g.label) || (i === 0 ? '高一' : '高二'),
        list: ((g && g.list) || []).filter(function (n) { return n && String(n).trim(); })
      };
    });
    if (!st.groups.some(function (g) { return g.list.length; })) st.groups = DEFAULT_SETTINGS.groups;
    // 旧模板 → 新默认模板
    if (st.titleTpl === OLD_TPL) st.titleTpl = DEFAULT_SETTINGS.titleTpl;
    delete st.classes;
    return st;
  }

  /** 今天所在月份的后一个月 */
  function nextMonth() {
    var y = today.getFullYear();
    var m = today.getMonth() + 2;      // getMonth() 是 0-based，+2 = 下个月
    if (m > 12) { m -= 12; y += 1; }
    return { y: y, m: m };
  }

  function init() {
    var saved = readStore();
    var restored = false;
    if (saved && saved.settings) {
      settings = migrateSettings(saved.settings);
      if (saved.state) {
        restored = true;
        var s = saved.state;
        state.step = s.step || 1;
        state.year = s.year || state.year;
        state.month = s.month || state.month;
        state.title = s.title || '';
        state.titleDirty = !!s.titleDirty;
        state.dates = s.dates || {};
        var pool = allClasses();
        state.picked = (s.picked || []).filter(function (n) { return pool.indexOf(n) >= 0; });
        state.start = s.start || '';
        state.quotas = s.quotas || {};
        state.calY = s.calY || state.year;
        state.calM = s.calM || state.month;
        state.msYear = s.msYear || state.calY;
      }
    }

    // 首次打开（或配置里没有进度）：日期默认 = 下个月的所有双休日，班级默认一个都不选
    if (!restored) {
      var nm = nextMonth();
      state.calY = nm.y;
      state.calM = nm.m;
      state.msYear = nm.y;
      weekendDays(nm.y, nm.m).forEach(function (d) {
        state.dates[SB.dateKey(nm.y, nm.m, d)] = { y: nm.y, m: nm.m, d: d };
      });
    }

    if (!state.title) syncTitle(true);

    if (!state.start || state.picked.indexOf(state.start) < 0) {
      state.start = state.picked[0] || '';
    }

    bindEvents();
    fillSettingsForm();
    go(state.step || 1);
  }

  /* ---------------- 步骤切换 ---------------- */

  var STEP_NAMES = ['标题', '日期', '班级', '轮换', '生成'];

  function go(n) {
    n = Math.max(1, Math.min(5, n));
    state.step = n;

    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) {
      p.hidden = parseInt(p.dataset.panel, 10) !== n;
    });

    Array.prototype.forEach.call(document.querySelectorAll('.step'), function (b) {
      var s = parseInt(b.dataset.step, 10);
      b.classList.toggle('active', s === n);
      b.classList.toggle('done', s < n);
    });

    $('btn-prev').disabled = n === 1;
    $('btn-next').hidden = n === 5;
    $('btn-download').hidden = n !== 5;

    $('foot-hint').textContent = '第 ' + n + ' / 5 步 · ' + STEP_NAMES[n - 1];

    if (n === 1) renderStep1();
    if (n === 2) renderStep2();
    if (n === 3) renderStep3();
    if (n === 4) renderStep4();
    if (n === 5) renderStep5();

    saveState();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 第 1 步 ---------------- */

  function renderStep1() {
    $('inp-title').value = state.title;
    $('hint-tpl').textContent = settings.titleTpl;
  }

  /* ---------------- 第 2 步 ---------------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** 某月所有周末的日期号 */
  function weekendDays(y, m) {
    var n = daysInMonth(y, m), out = [];
    for (var d = 1; d <= n; d++) {
      var dow = SB.weekday(y, m, d);
      if (dow === 0 || dow === 6) out.push(d);
    }
    return out;
  }

  function monthKey(y, m) { return y + '-' + pad2(m); }

  /** 月份多选条：一个月的周末全选 = on，选了一部分 = partial */
  function renderMonthStrip() {
    $('ms-year').textContent = state.msYear + ' 年';
    var html = '';
    for (var m = 1; m <= 12; m++) {
      var we = weekendDays(state.msYear, m);
      var picked = we.filter(function (d) { return state.dates[SB.dateKey(state.msYear, m, d)]; }).length;
      var cls = 'mchip' + (we.length && picked === we.length ? ' on' : (picked ? ' partial' : ''));
      html += '<button class="' + cls + '" data-m="' + m + '" title="选中/取消 ' +
        state.msYear + ' 年 ' + m + ' 月所有周末">' + m + ' 月<span>' +
        (picked ? picked + ' 天' : '—') + '</span></button>';
    }
    $('mchips').innerHTML = html;
  }

  function renderStep2() {
    var y = state.calY, m = state.calM;
    $('cal-label').textContent = y + ' 年 ' + m + ' 月';

    renderMonthStrip();

    var grid = $('cal-grid');
    grid.innerHTML = '';
    ['一', '二', '三', '四', '五', '六', '日'].forEach(function (w, i) {
      var h = document.createElement('div');
      h.className = 'cal-dow' + (i >= 5 ? ' we' : '');
      h.textContent = w;
      grid.appendChild(h);
    });

    var n = daysInMonth(y, m);
    var offset = (SB.weekday(y, m, 1) + 6) % 7;   // 周一为 0

    for (var i = 0; i < offset; i++) {
      var pad = document.createElement('div');
      pad.className = 'cal-cell empty';
      grid.appendChild(pad);
    }

    for (var d = 1; d <= n; d++) {
      (function (d) {
        var dow = SB.weekday(y, m, d);
        var key = SB.dateKey(y, m, d);
        var cell = document.createElement('div');
        cell.className = 'cal-cell' + (dow === 0 || dow === 6 ? ' weekend' : '') +
          (state.dates[key] ? ' selected' : '');
        cell.textContent = d;
        cell.title = m + '月' + d + '日 · 周' + '日一二三四五六'[dow];
        cell.addEventListener('click', function () {
          if (state.dates[key]) delete state.dates[key];
          else state.dates[key] = { y: y, m: m, d: d };
          if (!state.titleDirty) syncTitle();
          renderStep2();
          saveState();
        });
        grid.appendChild(cell);
      })(d);
    }

    var days = sortedDates();
    $('stat-days').textContent = days.length;
    $('stat-slots').textContent = days.length * perDay();

    // 已选日期：按月分组
    var groups = [], byKey = {};
    days.forEach(function (it) {
      var k = monthKey(it.y, it.m);
      if (!byKey[k]) { byKey[k] = { y: it.y, m: it.m, list: [] }; groups.push(byKey[k]); }
      byKey[k].list.push(it);
    });

    var chips = $('chips');
    if (!groups.length) {
      chips.innerHTML = '<div class="hint">还没有选日期，点上面的月份即可快速选中周末。</div>';
    } else {
      chips.innerHTML = groups.map(function (g) {
        return '<div class="chips-month">' + g.y + ' 年 ' + g.m + ' 月 · ' + g.list.length + ' 天</div>' +
          g.list.map(function (it) {
            return '<span class="chip">' + it.m + '月' + it.d + '日' +
              '<button data-del="' + it.y + '-' + it.m + '-' + it.d + '" title="移除">✕</button></span>';
          }).join('');
      }).join('');
    }
  }

  /* ---------------- 第 3 步 ---------------- */

  function addClass(name) {
    if (state.picked.indexOf(name) >= 0) return;
    state.picked.push(name);
    if (state.quotas[name] == null) state.quotas[name] = settings.defaultQuota;
    if (!state.start) state.start = name;
  }

  function removeClass(name) {
    var i = state.picked.indexOf(name);
    if (i < 0) return;
    state.picked.splice(i, 1);
    if (state.start === name) state.start = state.picked[0] || '';
  }

  function toggleClass(name) {
    if (state.picked.indexOf(name) >= 0) removeClass(name);
    else addClass(name);
    renderStep3();
    saveState();
  }

  function renderStep3() {
    var gs = settings.groups || [];
    for (var gi = 0; gi < 2; gi++) {
      var g = gs[gi] || { label: gi === 0 ? '高一' : '高二', list: [] };
      $('g' + gi + '-label').textContent = g.label || ('第' + (gi + 1) + '组');
      var pickedN = g.list.filter(function (n) { return state.picked.indexOf(n) >= 0; }).length;
      $('g' + gi + '-count').textContent = pickedN + ' / ' + g.list.length;

      var body = $('pool-g' + gi);
      if (!g.list.length) {
        body.innerHTML = '<div class="empty-tip">这一组还没有班级，去「设置」里添加</div>';
        continue;
      }
      body.innerHTML = '';
      g.list.forEach(function (name) {
        var on = state.picked.indexOf(name) >= 0;
        var el = document.createElement('div');
        el.className = 'pick-item' + (on ? ' picked' : '');
        el.innerHTML = '<span class="tick">' + (on ? '✓' : '＋') + '</span><span>' + esc(name) + '</span>';
        el.addEventListener('click', function () { toggleClass(name); });
        body.appendChild(el);
      });
    }

    var list = $('picked');
    $('picked-count').textContent = state.picked.length + ' 个参与';
    list.innerHTML = '';

    if (!state.picked.length) {
      list.innerHTML = '<div class="empty-tip">还没有选择班级</div>';
    }

    state.picked.forEach(function (name, i) {
      var g = groupOf(name);
      var li = document.createElement('li');
      li.innerHTML =
        '<span class="idx">' + (i + 1) + '</span>' +
        '<span class="name">' + esc(name) +
        (name === state.start ? '<span class="start-badge">起始</span>' : '') + '</span>' +
        '<span class="ops">' +
        '<button data-up="' + i + '" title="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button data-down="' + i + '" title="下移"' + (i === state.picked.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button data-remove="' + i + '" title="移出">✕</button>' +
        '</span>';
      li.title = g ? g.label : '';
      list.appendChild(li);
    });

    // 起始班级：按轮换顺序平铺，前面标年级
    $('sel-start').innerHTML = !state.picked.length
      ? '<option value="">（先在上面选班级）</option>'
      : state.picked.map(function (n) {
      var g = groupOf(n);
      var tag = g ? g.label + ' · ' : '';
      return '<option value="' + esc(n) + '"' + (n === state.start ? ' selected' : '') + '>' +
        esc(tag) + esc(n) + '</option>';
      }).join('');

    // 提示：岗位数与班级数是否匹配
    var note = $('note-class');
    var daysN = sortedDates().length;
    var need = daysN * perDay();
    var per = settings.defaultQuota;
    var oneRound = state.picked.length * per;
    if (state.picked.length && need) {
      note.innerHTML = '当前已选 <b>' + daysN + '</b> 天（' + esc(monthsText()) + '），共 <b>' + need +
        '</b> 个岗位；' + state.picked.length + ' 个班 × ' + per + ' 岗 = 一轮 <b>' + oneRound +
        '</b> 岗，将循环约 <b>' + (need / oneRound).toFixed(2) + '</b> 轮。不足一轮时，后面的班级排不到。';
      note.hidden = false;
      note.className = 'note';
    } else {
      if (daysN) {
        note.innerHTML = '默认没有预选班级：点上面的班级名加入轮换，再用「全选 / 反选」批量挑。';
        note.hidden = false;
        note.className = 'note';
      } else {
        note.hidden = true;
      }
    }
  }

  /* ---------------- 第 4 步 ---------------- */

  function renderStep4() {
    var body = $('quota-body');
    body.innerHTML = '';

    var model = buildModel();

    state.picked.forEach(function (name, i) {
      var tr = document.createElement('tr');
      if (name === state.start) tr.className = 'is-start';
      var q = state.quotas[name] == null ? settings.defaultQuota : state.quotas[name];
      var actual = model.counts[name] || 0;

      tr.innerHTML =
        '<td>' + (i + 1) + '</td>' +
        '<td><b>' + esc(name) + '</b>' +
        (name === state.start ? '<span class="start-tag">起始班级</span>' : '') + '</td>' +
        '<td><input type="number" min="0" max="30" value="' + q + '" data-quota="' + esc(name) + '"></td>' +
        '<td>' + actual + ' 岗</td>';
      body.appendChild(tr);
    });

    if (!state.picked.length) {
      body.innerHTML = '<tr><td colspan="4" class="empty-tip">请先在第 3 步选择班级</td></tr>';
    }

    renderStep4Summary(model);
  }

  // 汇总 + 排位预览（改岗位数时只刷新这部分，避免输入框失焦）
  function renderStep4Summary(model) {
    var need = model.total;
    var cycleLen = model.cycle.length;
    $('q-perday').textContent = perDay() + ' 个';
    $('q-total').textContent = need + ' 个';
    $('q-cycle').textContent = cycleLen + ' 个';
    $('q-rounds').textContent = cycleLen ? (need / cycleLen).toFixed(2) + ' 轮' : '—';

    // 每行的"实际排到"会随任一班配额变化
    [].forEach.call(document.querySelectorAll('#quota-body [data-quota]'), function (inp) {
      var td = inp.closest('tr') && inp.closest('tr').children[3];
      if (td) td.textContent = (model.counts[inp.dataset.quota] || 0) + ' 岗';
    });

    // 排位预览
    var parts = [];
    var last = null, cnt = 0;
    model.cycle.forEach(function (name) {
      if (name === last) { cnt++; }
      else { if (last) parts.push(esc(last) + '×' + cnt); last = name; cnt = 1; }
    });
    if (last) parts.push(esc(last) + '×' + cnt);

    var line1 = parts.length
      ? '一轮循环（' + cycleLen + ' 岗）：' + parts.join(' → ')
      : '尚未设置岗位数';

    var firstBlock = model.blocks[0];
    var line2 = '';
    if (firstBlock) {
      var am = firstBlock.slots.filter(function (s) { return s.half === 'am'; });
      var pm = firstBlock.slots.filter(function (s) { return s.half === 'pm'; });
      var short = function (arr) {
        return arr.map(function (s) { return esc(s.cls || '—'); }).join(' / ');
      };
      line2 = firstBlock.text + '（' + firstBlock.m + '月' + firstBlock.d + '日）<br>' +
        '上午：' + short(am) + '<br>下午：' + short(pm);
    }

    $('seq-preview').innerHTML =
      '<div style="margin-bottom:8px">' + line1 + '</div>' +
      (line2 ? '<div style="color:#7b838d">' + line2 + '</div>' : '');
  }

  /* ---------------- 第 5 步 ---------------- */

  function renderStep5() {
    var model = buildModel();
    var ok = model.total > 0 && model.cycle.length > 0;

    $('meta-file').textContent = SB.safeFileName(model);
    $('meta-days').textContent = model.blocks.length + ' 天';
    $('meta-total').textContent = model.total + ' 个';

    var note = $('gen-note');
    if (!ok) {
      var msgs = [];
      if (!model.blocks.length) msgs.push('还没有选择任何日期');
      if (!model.cycle.length) msgs.push('还没有选择班级或岗位数为 0');
      note.innerHTML = '<div class="note">' + msgs.join('；') + '，请返回前面的步骤补充。</div>';
    } else {
      note.innerHTML = '';
    }

    $('btn-download').disabled = !ok;

    // 预览表
    var table = $('preview-table');
    var html = '<colgroup><col class="c-a"><col class="c-b"><col class="c-c"><col class="c-d">' +
      '<col class="c-e"><col class="c-f"><col class="c-g"><col class="c-h"></colgroup>';

    html += '<tbody>';
    html += '<tr class="title-row"><td colspan="8">' + esc(model.title) + '</td></tr>';

    model.blocks.forEach(function (b, bi) {
      var isLastBlock = bi === model.blocks.length - 1;
      html += '<tr class="header-row">';
      model.headers.forEach(function (h, i) {
        html += '<td class="' + (i === 0 ? 'first-col ' : '') + (i === 7 ? 'last-col' : '') + '">' + esc(h) + '</td>';
      });
      html += '</tr>';

      b.slots.forEach(function (s, idx) {
        html += '<tr>';
        if (idx === 0) {
          html += '<td class="date-cell' + (isLastBlock ? ' lb' : '') + '" rowspan="' + b.slots.length + '">' + b.text + '</td>';
        }
        html += '<td class="' + (idx === 0 ? 'first-col' : '') + '">' + s.seq + '</td>';
        html += '<td>' + esc(s.time) + '</td>';
        html += '<td>' + esc(s.cls) + '</td>';
        html += '<td></td><td></td>';
        html += '<td>' + esc(model.duration) + '</td>';
        html += '<td class="last-col">' + esc(model.venue) + '</td>';
        html += '</tr>';
      });
    });
    html += '</tbody>';
    table.innerHTML = html;
  }

  /* ---------------- 下载 ---------------- */

  function download() {
    var model = buildModel();
    if (!model.total || !model.cycle.length) {
      toast('还缺日期或班级，无法生成', true);
      return;
    }
    try {
      var wb = SB.writeWorkbook(window.ExcelJS, model);
      wb.xlsx.writeBuffer().then(function (buf) {
        var blob = new Blob([buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = SB.safeFileName(model);
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        toast('已生成：' + SB.safeFileName(model));
      }).catch(function (err) {
        console.error(err);
        toast('生成失败：' + err.message, true);
      });
    } catch (err) {
      console.error(err);
      toast('生成失败：' + err.message, true);
    }
  }

  /* ---------------- 事件 ---------------- */

  function bindEvents() {
    // 步骤条
    $('steps').addEventListener('click', function (e) {
      var b = e.target.closest('.step');
      if (b) go(parseInt(b.dataset.step, 10));
    });

    $('btn-prev').addEventListener('click', function () { go(state.step - 1); });
    $('btn-next').addEventListener('click', function () { go(state.step + 1); });
    $('btn-download').addEventListener('click', download);

    // 第 1 步
    $('inp-title').addEventListener('input', function () {
      state.title = this.value;
      state.titleDirty = true;
      saveState();
    });
    $('btn-title-reset').addEventListener('click', function () {
      state.titleDirty = false;
      syncTitle(true);
      renderStep1(); saveState();
      toast('已按模板重新生成标题');
    });

    // 第 2 步：月份多选条
    $('ms-prev').addEventListener('click', function () {
      state.msYear--; renderStep2(); saveState();
    });
    $('ms-next').addEventListener('click', function () {
      state.msYear++; renderStep2(); saveState();
    });
    $('mchips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]');
      if (!b) return;
      var m = parseInt(b.dataset.m, 10);
      var y = state.msYear;
      var we = weekendDays(y, m);
      var all = we.length && we.every(function (d) { return state.dates[SB.dateKey(y, m, d)]; });
      var n = daysInMonth(y, m);
      if (all) {
        // 整月移出（含手工加进去的工作日）
        for (var d = 1; d <= n; d++) delete state.dates[SB.dateKey(y, m, d)];
      } else {
        we.forEach(function (d) { state.dates[SB.dateKey(y, m, d)] = { y: y, m: m, d: d }; });
      }
      state.calY = y; state.calM = m;
      if (!state.titleDirty) syncTitle();
      renderStep2(); saveState();
    });

    // 第 2 步
    $('cal-prev').addEventListener('click', function () { shiftCal(-1); });
    $('cal-next').addEventListener('click', function () { shiftCal(1); });
    $('cal-weekends').addEventListener('click', function () {
      var y = state.calY, m = state.calM;
      weekendDays(y, m).forEach(function (d) {
        state.dates[SB.dateKey(y, m, d)] = { y: y, m: m, d: d };
      });
      if (!state.titleDirty) syncTitle();
      renderStep2(); saveState();
    });
    $('cal-workdays').addEventListener('click', function () {
      var y = state.calY, m = state.calM, n = daysInMonth(y, m);
      for (var d = 1; d <= n; d++) {
        var dow = SB.weekday(y, m, d);
        if (dow !== 0 && dow !== 6) state.dates[SB.dateKey(y, m, d)] = { y: y, m: m, d: d };
      }
      if (!state.titleDirty) syncTitle();
      renderStep2(); saveState();
    });
    $('cal-clear').addEventListener('click', function () {
      state.dates = {};
      if (!state.titleDirty) syncTitle();
      renderStep2(); saveState();
    });
    $('chips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]');
      if (!b) return;
      var p = b.dataset.del.split('-');
      delete state.dates[SB.dateKey(+p[0], +p[1], +p[2])];
      if (!state.titleDirty) syncTitle();
      renderStep2(); saveState();
    });

    // 第 3 步：按年级全选 / 反选
    document.addEventListener('click', function (e) {
      var all = e.target.closest('[data-group-all]');
      var inv = e.target.closest('[data-group-invert]');
      if (!all && !inv) return;
      var gi = parseInt((all || inv).dataset[all ? 'groupAll' : 'groupInvert'], 10);
      var g = settings.groups[gi];
      if (!g) return;
      g.list.forEach(function (name) {
        var on = state.picked.indexOf(name) >= 0;
        if (all && !on) addClass(name);
        if (inv) { if (on) removeClass(name); else addClass(name); }
      });
      renderStep3(); saveState();
    });

    // 第 3 步
    $('picked').addEventListener('click', function (e) {
      var up = e.target.closest('[data-up]');
      var down = e.target.closest('[data-down]');
      var rm = e.target.closest('[data-remove]');
      if (up) {
        var i = +up.dataset.up;
        var t = state.picked[i]; state.picked[i] = state.picked[i - 1]; state.picked[i - 1] = t;
      } else if (down) {
        var j = +down.dataset.down;
        var t2 = state.picked[j]; state.picked[j] = state.picked[j + 1]; state.picked[j + 1] = t2;
      } else if (rm) {
        var k = +rm.dataset.remove;
        var name = state.picked[k];
        state.picked.splice(k, 1);
        if (state.start === name) state.start = state.picked[0] || '';
      } else {
        return;
      }
      renderStep3(); saveState();
    });
    $('sel-start').addEventListener('change', function () {
      state.start = this.value;
      renderStep3(); saveState();
    });

    // 第 4 步：岗位数输入
    $('quota-body').addEventListener('input', function (e) {
      var inp = e.target.closest('[data-quota]');
      if (!inp) return;
      var name = inp.dataset.quota;
      var v = parseInt(inp.value, 10);
      if (isNaN(v) || v < 0) v = 0;
      state.quotas[name] = v;
      renderStep4Summary(buildModel());
      saveState();
    });

    // 设置
    $('btn-settings').addEventListener('click', openSettings);
    $('btn-modal-close').addEventListener('click', closeSettings);
    $('btn-modal-cancel').addEventListener('click', closeSettings);
    $('btn-modal-save').addEventListener('click', saveSettings);
    $('btn-modal-reset').addEventListener('click', function () { fillSettingsForm(DEFAULT_SETTINGS); });

    // 配置导出 / 导入（换电脑、备份、发给同事用）
    $('btn-export-cfg').addEventListener('click', function () {
      var data = JSON.stringify({ settings: settings, state: state }, null, 2);
      var blob = new Blob([data], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '排班表生成器配置.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    });

    $('btn-import-cfg').addEventListener('click', function () { $('file-import-cfg').click(); });
    $('file-import-cfg').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(String(reader.result));
          if (!obj || !obj.settings) throw new Error('文件里没有 settings');
          var next = migrateSettings(obj.settings);
          var total = next.groups.reduce(function (a, g) { return a + g.list.length; }, 0);
          if (!total) throw new Error('班级列表无效');
          writeStore({ settings: next, state: obj.state || null });
          toast('配置已导入，页面将重新载入');
          setTimeout(function () { location.reload(); }, 600);
        } catch (err) {
          toast('导入失败：' + err.message, true);
        }
      };
      reader.readAsText(f);
      e.target.value = '';
    });
    $('modal').addEventListener('click', function (e) {
      if (e.target === $('modal')) closeSettings();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('modal').hidden) closeSettings();
    });
  }

  function shiftCal(delta) {
    var m = state.calM + delta;
    var y = state.calY;
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    state.calM = m; state.calY = y;

    renderStep2(); saveState();
  }

  /* ---------------- 设置弹窗 ---------------- */

  function fillSettingsForm(src) {
    var s = src || settings;
    $('set-venue-short').value = s.venueShort;
    $('set-venue-full').value = s.venueFull;
    $('set-duration').value = s.duration;
    $('set-title-tpl').value = s.titleTpl;
    $('set-am-time').value = s.amTime;
    $('set-am-count').value = s.amCount;
    $('set-pm-time').value = s.pmTime;
    $('set-pm-count').value = s.pmCount;
    $('set-default-quota').value = s.defaultQuota;
    var gs = s.groups || DEFAULT_SETTINGS.groups;
    [0, 1].forEach(function (i) {
      var g = gs[i] || { label: '', list: [] };
      $('set-label-' + i).value = g.label || '';
      $('set-classes-' + i).value = (g.list || []).join('\n');
    });
  }

  function openSettings() {
    fillSettingsForm();
    $('modal').hidden = false;
  }

  function closeSettings() {
    $('modal').hidden = true;
  }

  function parseList(id) {
    return $(id).value.split(/\r?\n/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length; });
  }

  function saveSettings() {
    var groups = [0, 1].map(function (i) {
      var label = $('set-label-' + i).value.trim() || (i === 0 ? '高一' : '高二');
      return { label: label, list: parseList('set-classes-' + i) };
    });

    if (!groups[0].list.length && !groups[1].list.length) {
      toast('班级列表不能为空', true);
      return;
    }
    // 同一班级不能出现在两组里
    var dup = groups[0].list.filter(function (n) { return groups[1].list.indexOf(n) >= 0; });
    if (dup.length) {
      toast('两组里都有：' + dup.join('、'), true);
      return;
    }

    settings.venueShort = $('set-venue-short').value.trim() || DEFAULT_SETTINGS.venueShort;
    settings.venueFull = $('set-venue-full').value.trim();
    settings.duration = $('set-duration').value.trim();
    settings.titleTpl = $('set-title-tpl').value.trim() || DEFAULT_SETTINGS.titleTpl;
    settings.amTime = $('set-am-time').value.trim();
    settings.pmTime = $('set-pm-time').value.trim();
    settings.amCount = Math.max(0, parseInt($('set-am-count').value, 10) || 0);
    settings.pmCount = Math.max(0, parseInt($('set-pm-count').value, 10) || 0);
    settings.defaultQuota = Math.max(1, parseInt($('set-default-quota').value, 10) || 4);
    settings.groups = groups;

    // 班级列表变化后，清理已不存在的班级
    var pool = allClasses();
    state.picked = state.picked.filter(function (n) { return pool.indexOf(n) >= 0; });
    state.picked.forEach(function (n) {
      if (state.quotas[n] == null) state.quotas[n] = settings.defaultQuota;
    });
    if (state.start && pool.indexOf(state.start) < 0) {
      state.start = state.picked[0] || '';
    }

    syncTitle();
    closeSettings();
    go(state.step);
    toast('设置已保存');
  }

  /* ---------------- 启动 ---------------- */

  document.addEventListener('DOMContentLoaded', init);
})();
