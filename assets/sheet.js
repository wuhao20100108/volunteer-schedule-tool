/*!
 * 志愿者服务安排表 —— 生成核心
 * 纯函数：把配置算成"表格模型"，再由 writeWorkbook 写成 xlsx。
 * 同一份模型也被页面用来做预览，保证预览与下载文件完全一致。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SheetBuilder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HEADERS = ['序号', '日期', '时间', '班级', '姓名', '手机号', '学时', '服务地点'];
  var COLS = 8;

  /* ---------- 基础工具 ---------- */

  // Excel 1900 日期系统序列号（与原表一致：2026-12-05 → 46361）
  function dateSerial(y, m, d) {
    var n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
    // Excel 把 1900 年当闰年（虚构的 1900-02-29），1900-03-01 之前的序号要减 1
    if (y < 1900 || (y === 1900 && (m < 3))) n -= 1;
    return n;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // 稳定的日期键，用于去重/排序
  function dateKey(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }

  function dateText(y, m, d, withYear) {
    return (withYear ? y + '年' : '') + m + '月' + d + '日';
  }

  /** 日期集合 → 月份标签："2026年12月" / "2026年7月-8月" / "2026年12月-2027年1月" */
  function monthsLabel(dates) {
    if (!dates || !dates.length) return '';
    var seen = {}, keys = [];
    dates.forEach(function (dt) {
      var k = dt.y + '-' + pad2(dt.m);
      if (!seen[k]) { seen[k] = 1; keys.push(k); }
    });
    keys.sort();
    var a = keys[0].split('-'), b = keys[keys.length - 1].split('-');
    var y1 = +a[0], m1 = +a[1], y2 = +b[0], m2 = +b[1];
    if (y1 !== y2) return y1 + '年' + m1 + '月-' + y2 + '年' + m2 + '月';
    var ms = keys.map(function (k) { return +k.split('-')[1]; });
    if (ms.length === 1) return y1 + '年' + m1 + '月';
    var step = ms.every(function (m, i) { return i === 0 || m === ms[i - 1] + 1; });
    if (step) return y1 + '年' + m1 + '月-' + m2 + '月';
    return y1 + '年' + ms.join('月、') + '月';
  }

  function weekday(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); } // 0=周日

  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  /* ---------- 轮换序列 ---------- */

  /**
   * 按"起始班级 + 各班岗位数"生成循环队列。
   * 例：班级 [4班×1, 5班×4, 6班×4]，起始 4班
   *   → ['4班','5班','5班','5班','5班','6班','6班','6班','6班'] 不断重复
   */
  function buildCycle(classes, startName) {
    var n = classes.length;
    if (!n) return { cycle: [], order: [] };
    var s = -1;
    for (var i = 0; i < n; i++) if (classes[i].name === startName) { s = i; break; }
    if (s < 0) s = 0;
    // 从起始班开始，按用户排定的先后顺序绕一圈
    var order = [];
    for (var k = 0; k < n; k++) order.push(classes[(s + k) % n]);

    var cycle = [];
    order.forEach(function (c) {
      var quota = parseInt(c.quota, 10);
      if (!(quota > 0)) return;
      for (var j = 0; j < quota; j++) cycle.push(c.name);
    });
    return { cycle: cycle, order: order };
  }

  /* ---------- 模型 ---------- */

  /**
   * cfg = {
   *   title, venue, duration,
   *   dates: [{y,m,d}...],
   *   slots: { am:{time,count}, pm:{time,count} },
   *   classes: [{name, quota}...],   // 已按轮换顺序排好
   *   startClass: '高二5班'
   * }
   */
  function buildModel(cfg) {
    var am = cfg.slots.am, pm = cfg.slots.pm;
    var amCount = Math.max(0, parseInt(am.count, 10) || 0);
    var pmCount = Math.max(0, parseInt(pm.count, 10) || 0);
    var perDay = amCount + pmCount;

    var dates = (cfg.dates || []).slice().sort(function (a, b) {
      return dateSerial(a.y, a.m, a.d) - dateSerial(b.y, b.m, b.d);
    });

    var multiYear = dates.length > 1 && dates[0].y !== dates[dates.length - 1].y;

    var built = buildCycle(cfg.classes || [], cfg.startClass);
    var cycle = built.cycle;

    var counts = {};      // 每个班实际落到几个岗位
    var blocks = [];
    var cursor = 0;

    dates.forEach(function (dt) {
      var slots = [];
      var i;
      for (i = 0; i < amCount; i++) {
        var c1 = cycle.length ? cycle[cursor % cycle.length] : '';
        cursor++;
        if (c1) counts[c1] = (counts[c1] || 0) + 1;
        slots.push({ seq: i + 1, time: am.time, cls: c1, half: 'am' });
      }
      for (i = 0; i < pmCount; i++) {
        var c2 = cycle.length ? cycle[cursor % cycle.length] : '';
        cursor++;
        if (c2) counts[c2] = (counts[c2] || 0) + 1;
        slots.push({ seq: i + 1, time: pm.time, cls: c2, half: 'pm' });
      }
      blocks.push({
        y: dt.y, m: dt.m, d: dt.d,
        key: dateKey(dt.y, dt.m, dt.d),
        serial: dateSerial(dt.y, dt.m, dt.d),
        text: dateText(dt.y, dt.m, dt.d, multiYear),
        slots: slots
      });
    });

    return {
      title: cfg.title || '',
      venue: cfg.venue || '',
      duration: cfg.duration || '',
      headers: HEADERS.slice(),
      am: { time: am.time, count: amCount },
      pm: { time: pm.time, count: pmCount },
      perDay: perDay,
      total: blocks.length * perDay,
      blocks: blocks,
      multiYear: multiYear,
      months: monthsLabel(dates),
      cycle: cycle,
      order: built.order.map(function (c) { return c.name; }),
      counts: counts
    };
  }

  /* ---------- 预览用的行序列 ---------- */

  // 返回 [{type:'title'|'header'|'data', ...}]，行号从 1 开始
  function layout(model) {
    var rows = [{ type: 'title', text: model.title }];
    model.blocks.forEach(function (b) {
      var headerRow = rows.length + 1;
      rows.push({ type: 'header', row: headerRow });
      b.slots.forEach(function (s, idx) {
        rows.push({
          type: 'data',
          row: rows.length + 1,
          block: b,
          slot: s,
          firstOfBlock: idx === 0,
          rowInBlock: idx
        });
      });
    });
    return rows;
  }

  /* ---------- xlsx 写入 ---------- */

  var THIN = { style: 'thin', color: { argb: 'FF000000' } };
  var MED = { style: 'medium', color: { argb: 'FF000000' } };
  var FONT = 'Microsoft YaHei';

  /**
   * 样式规格沿用样例表：
   * 行高 18 / 默认列宽 14，D 列 13.675、H 列 44.1
   * 外框（标题行上/左/右、表头行首末列、末行底边）统一 medium，内部一律 thin；
   * 表头行上下 medium 作块分隔线；紧跟表头的那行数据不留上边框（避免双线）
   * 正文 10 号、标题 11 号（不写 sz，继承默认）加粗；全部水平垂直居中
   */
  function writeWorkbook(ExcelJS, model, opt) {
    opt = opt || {};
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('工作表1');

    ws.properties.defaultRowHeight = 18;
    ws.properties.defaultColWidth = 14;
    ws.getColumn(4).width = 13.675;
    ws.getColumn(8).width = 44.1;

    function border(cell, t, r, b, l) {
      cell.border = { top: t, right: r, bottom: b, left: l };
    }
    function styleBody(cell) {
      cell.font = { name: FONT, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    var row = 1;

    // 标题
    ws.mergeCells(row, 1, row, COLS);
    var tc = ws.getCell(row, 1);
    tc.value = model.title;
    tc.font = { name: FONT, bold: true };
    tc.alignment = { horizontal: 'center', vertical: 'middle' };
    // 合并区内每格样式需一致：外框 medium、底边留给表头的上粗线
    for (var c = 1; c <= COLS; c++) {
      border(ws.getCell(row, c), MED, MED, null, MED);
    }
    row++;

    model.blocks.forEach(function (b) {
      // 表头行（每个日期块前都重复）
      for (var i = 0; i < COLS; i++) {
        var hc = ws.getCell(row, i + 1);
        hc.value = HEADERS[i];
        styleBody(hc);
        hc.font = { name: FONT, size: 10, bold: true };
        border(hc, MED,
          i === COLS - 1 ? MED : THIN,
          MED,
          i === 0 ? MED : THIN);
      }
      var headerRow = row;
      row++;

      var blockStart = row;
      var totalSlots = b.slots.length;
      b.slots.forEach(function (s, si) {
        var cells = ws.getRow(row);
        cells.getCell(1).value = s.seq;
        cells.getCell(3).value = s.time;
        cells.getCell(4).value = s.cls || null;
        cells.getCell(7).value = model.duration;
        cells.getCell(8).value = model.venue;
        var isFirstRowOfBlock = si === 0;
        var isLastRowOfSheet = si === totalSlots - 1 && b === model.blocks[model.blocks.length - 1];
        for (var k = 0; k < COLS; k++) {
          var cell = cells.getCell(k + 1);
          styleBody(cell);
          // 日期列在合并区内：上下不留线
          var isDateCol = (k + 1) === 2;
          border(cell,
            isDateCol || isFirstRowOfBlock ? null : THIN,          // 紧跟表头的那行不留上边框
            (k + 1) === COLS ? MED : THIN,
            isDateCol ? null : (isLastRowOfSheet ? MED : THIN),    // 整表最后一行用粗线收口
            (k + 1) === 1 ? MED : THIN);
        }
        row++;
      });

      // 日期：写在合并区首格，数值 + 自定义格式
      var dc = ws.getCell(blockStart, 2);
      dc.value = b.serial;
      dc.numFmt = 'm"月"d"日";@';
      var last = blockStart + b.slots.length - 1;
      if (b.slots.length > 1) ws.mergeCells(blockStart, 2, last, 2);
      // 合并区内每格样式须一致；最后一块的日期格用粗线收口，别让外框缺一角
      var isLastBlock = b === model.blocks[model.blocks.length - 1];
      for (var rb = blockStart; rb <= last; rb++) {
        border(ws.getCell(rb, 2), null, THIN, isLastBlock ? MED : null, THIN);
      }
    });

    // 表名与文件名
    wb.title = model.title;
    return wb;
  }

  /* ---------- 文件名 ---------- */

  function safeFileName(model) {
    var base = (model.title || '志愿者服务安排表').trim();
    base = base.replace(/[\\/:*?"<>|\r\n\t]/g, '').replace(/\s+/g, '');
    return base + '.xlsx';
  }

  return {
    HEADERS: HEADERS,
    COLS: COLS,
    dateSerial: dateSerial,
    dateKey: dateKey,
    dateText: dateText,
    monthsLabel: monthsLabel,
    weekday: weekday,
    daysInMonth: daysInMonth,
    buildCycle: buildCycle,
    buildModel: buildModel,
    layout: layout,
    writeWorkbook: writeWorkbook,
    safeFileName: safeFileName
  };
});
