/* 2027年1月：10 个周末日 + 3 上午 / 2 下午 的非常规场次 */
const ExcelJS = require('../lib/exceljs.min.js');
const SB = require('../assets/sheet.js');
const fs = require('fs');

const model = SB.buildModel({
  title: '2027年1月淞沪馆志愿者服务安排表',
  venue: '淞沪馆（吴淞口路813号上海淞沪抗战纪念公园内）',
  duration: '4小时（6学时）',
  dates: [2,3,9,10,16,17,23,24,30,31].map(d => ({y:2027, m:1, d})),
  slots: { am:{time:'8:30-12:00', count:3}, pm:{time:'12:30-16:00', count:2} },
  classes: ['高二1班','高二2班','高二3班','高二4班'].map(name => ({name, quota:4})),
  startClass: '高二2班'
});
console.log('10 天 × 5 岗 =', model.total, '| 排位前 6:', model.blocks[0].slots.slice(0,6).map(s=>s.cls).join(','));
const wb = SB.writeWorkbook(ExcelJS, model);
wb.xlsx.writeBuffer().then(buf => {
  fs.writeFileSync('/tmp/gen_jan.xlsx', Buffer.from(buf));
  console.log('written /tmp/gen_jan.xlsx', buf.byteLength, 'bytes');
});
