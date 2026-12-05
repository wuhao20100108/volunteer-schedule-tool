/* 用生成器产出 2026年12月表，供与样例表逐格比对 */
const ExcelJS = require('../lib/exceljs.min.js');
const SB = require('../assets/sheet.js');
const fs = require('fs');

const classes = ['高二4班','高二5班','高二6班','高二7班','高二8班','高二9班',
                 '高二10班','高二11班','高二12班','高二1班','高二2班','高二3班'];

const model = SB.buildModel({
  title: '2026年12月淞沪馆志愿者服务安排表',
  venue: '淞沪馆（吴淞口路813号上海淞沪抗战纪念公园内）',
  duration: '4小时（6学时）',
  dates: [5,6,12,13,19,20,26,27].map(d => ({y:2026, m:12, d})),
  slots: { am:{time:'8:30-12:00', count:4}, pm:{time:'12:30-16:00', count:5} },
  classes: classes.map(name => ({name, quota:4})),
  startClass: '高二4班'
});

console.log('blocks', model.blocks.length, 'perDay', model.perDay, 'total', model.total, 'cycle', model.cycle.length);
console.log('first day am :', model.blocks[0].slots.slice(0,4).map(s=>s.cls).join(' '));
console.log('first day pm :', model.blocks[0].slots.slice(4).map(s=>s.cls).join(' '));
console.log('counts', model.counts);

const wb = SB.writeWorkbook(ExcelJS, model);
wb.xlsx.writeBuffer().then(buf => {
  fs.writeFileSync('/tmp/gen_dec.xlsx', Buffer.from(buf));
  console.log('written /tmp/gen_dec.xlsx', buf.byteLength, 'bytes | filename:', SB.safeFileName(model));
});
