const SB = require('../assets/sheet.js');
const assert = require('assert');

function mk(dates, slots, classes, start) {
  return SB.buildModel({
    title: 'T', venue: 'V', duration: 'D', dates,
    slots, classes, startClass: start
  });
}
const S = (a, c) => ({ am: { time: 'A', count: a }, pm: { time: 'P', count: c } });

// 1) 常规：8 天 / 4+5 / 12 班，总数与配额校验
let m = mk(Array.from({length:8}, (_,i)=>({y:2026,m:12,d:5+i})), S(4,5),
           Array.from({length:12},(_,i)=>({name:'C'+i, quota:4})), 'C3');
assert.strictEqual(m.total, 72);
assert.strictEqual(m.blocks.length, 8);
assert.strictEqual(m.blocks.reduce((s,b)=>s+b.slots.length,0), 72);
assert.ok(m.blocks.every(b => b.slots.filter(s=>s.half==='am').length===4));
assert.ok(m.blocks.every(b => b.slots.filter(s=>s.half==='pm').length===5));
assert.deepStrictEqual(m.blocks[0].slots.map(s=>s.seq), [1,2,3,4,1,2,3,4,5]);
assert.strictEqual(m.blocks[0].slots[0].cls, 'C3');           // 起始班先排
console.log('1 常规 72 岗 OK  cycle=', m.cycle.length, 'counts=', JSON.stringify(m.counts));

// 2) 极端场次：10 天 / 3+2 / 4 班，含 quota=0
m = mk(Array.from({length:10}, (_,i)=>({y:2027,m:1,d:2+i})), S(3,2),
       [{name:'A',quota:2},{name:'B',quota:3},{name:'C',quota:1},{name:'D',quota:0}], 'B');
assert.strictEqual(m.total, 50);
assert.strictEqual(m.cycle.length, 6);                        // 2+3+1+0
assert.strictEqual(m.counts['D'], undefined);                 // quota 0 不出现
assert.strictEqual(m.blocks[0].slots[0].cls, 'B');
assert.ok(m.blocks.every(b => b.slots.filter(s=>s.half==='am').length===3));
console.log('2 10天/3+2/quota含0 OK  counts=', JSON.stringify(m.counts));

// 3) 单班单日
m = mk([{y:2027,m:2,d:28}], S(1,1), [{name:'独苗班',quota:4}], '独苗班');
assert.strictEqual(m.total, 2);
assert.deepStrictEqual(m.blocks[0].slots.map(s=>s.cls), ['独苗班','独苗班']);
console.log('3 单班单日 OK');

// 4) 起始班为空时退回第一个
m = mk([{y:2027,m:3,d:1}], S(1,1), [{name:'X',quota:1},{name:'Y',quota:1}], '不存在');
assert.strictEqual(m.blocks[0].slots[0].cls, 'X');
console.log('4 起始班非法时回退 OK');

// 5) 日期序列号与文件名
assert.strictEqual(SB.dateSerial(2026,12,5), 46361);
assert.strictEqual(SB.dateSerial(2026,11,7), 46333);
assert.strictEqual(SB.dateSerial(1900,1,1), 1);
assert.strictEqual(SB.dateKey(2026,12,5), '2026-12-05');
assert.strictEqual(SB.dateText(2026,12,5), '12月5日');
assert.strictEqual(SB.weekday(2026,12,5), 6);      // 0=周日 → 6=周六
assert.strictEqual(SB.daysInMonth(2028,2), 29);
assert.strictEqual(SB.daysInMonth(2027,2), 28);
console.log('5 日期工具 OK  2028-02 天数=', SB.daysInMonth(2028,2));

// 6) 文件名清洗
assert.strictEqual(SB.safeFileName({title:'2026年12月淞沪馆志愿者服务安排表'}), '2026年12月淞沪馆志愿者服务安排表.xlsx');
assert.strictEqual(SB.safeFileName({title:' A/B:C*D? '}), 'ABCD.xlsx');
console.log('6 文件名清洗 OK');

// 7) 跨月 / 多月标签
assert.strictEqual(SB.monthsLabel([{y:2026,m:12,d:5}]), '2026年12月');
assert.strictEqual(SB.monthsLabel([{y:2026,m:7,d:4},{y:2026,m:8,d:30}]), '2026年7月-8月');
assert.strictEqual(SB.monthsLabel([{y:2026,m:7,d:4},{y:2026,m:12,d:5}]), '2026年7月、12月');
assert.strictEqual(SB.monthsLabel([{y:2026,m:12,d:5},{y:2027,m:1,d:3}]), '2026年12月-2027年1月');
console.log('7 多月标签 OK');

// 8) 跨年时日期带年份
let mv = mk([{y:2026,m:12,d:19},{y:2027,m:1,d:9}], S(2,2),
            [{name:'A',quota:2}], 'A');
assert.strictEqual(mv.multiYear, true);
assert.ok(mv.blocks[0].text.indexOf('2026年') === 0, mv.blocks[0].text);
assert.ok(mv.blocks[1].text.indexOf('2027年') === 0, mv.blocks[1].text);
assert.strictEqual(mv.months, '2026年12月-2027年1月');
console.log('8 跨年日期 OK  ', mv.blocks.map(b=>b.text).join(' / '));

console.log('\n全部断言通过');
