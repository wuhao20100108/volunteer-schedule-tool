"""把生成的表和「样例表」逐格比一遍（合并区、列宽、字体、日期、值）。

样例表默认取 ../../表格/2026年12月淞沪馆志愿者服务安排表.xlsx，
也可以用环境变量 SAMPLE_XLSX 指到别的文件。
"""
import datetime
import os
import sys
import tempfile
import zipfile

import openpyxl

def load_orig(path):
    tmp = os.path.join(tempfile.mkdtemp(), '_orig_fix.xlsx')
    with zipfile.ZipFile(path) as z, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as o:
        for n in z.namelist():
            d = z.read(n)
            if n == 'xl/styles.xml':
                d = d.decode('utf-8').replace('<fill/>','<fill><patternFill patternType="none"/></fill>').encode('utf-8')
            o.writestr(n, d)
    return openpyxl.load_workbook(tmp).active

SAMPLE = os.environ.get('SAMPLE_XLSX',
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '表格',
                 '2026年12月淞沪馆志愿者服务安排表.xlsx'))
orig = load_orig(SAMPLE)
GEN = os.environ.get('GEN_XLSX', '/tmp/gen_dec.xlsx')
gen = openpyxl.load_workbook(GEN).active   # 直接读，验证不再需要补丁

print('== 尺寸')
print('  orig', orig.dimensions, '| gen', gen.dimensions)

print('== 合并区')
mo = sorted([str(m) for m in orig.merged_cells.ranges], key=lambda s:(len(s),s))
mg = sorted([str(m) for m in gen.merged_cells.ranges], key=lambda s:(len(s),s))
print('  orig', mo)
print('  gen ', mg)
print('  equal:', mo == mg)

print('== 列宽')
print('  orig', {k:v.width for k,v in orig.column_dimensions.items()})
print('  gen ', {k:v.width for k,v in gen.column_dimensions.items()})

print('== 默认行高/列宽')
print('  orig', orig.sheet_format.defaultColWidth, orig.sheet_format.defaultRowHeight)
print('  gen ', gen.sheet_format.defaultColWidth, gen.sheet_format.defaultRowHeight)

print('== 逐格比对（A/C/G/H 列 + 标题 + 表头）')
bad = 0
for r in range(1, 82):
    for c in (1,3,7,8):
        a, b = orig.cell(r,c).value, gen.cell(r,c).value
        if a != b:
            bad += 1
            if bad <= 6: print('   DIFF r%d c%d: %r != %r' % (r,c,a,b))
print('  差异格数:', bad)

print('== 日期列（跳过内部空行）')
diffs = []
for r in range(3, 82):
    if isinstance(orig.cell(r,1).value, int):
        if orig.cell(r,2).value != gen.cell(r,2).value: diffs.append(r)
print('  日期差异行:', diffs or '无')

print('== 字体 / 对齐 / 数字格式')
def sig(ws, r, c):
    cl = ws.cell(r,c)
    return (cl.font.name, cl.font.sz, cl.font.b,
            cl.alignment.horizontal, cl.alignment.vertical, cl.number_format)
for rc in [(1,1),(2,1),(2,8),(3,1),(3,2),(3,3),(11,8)]:
    print('  r%dc%d orig %s | gen %s' % (rc[0], rc[1], sig(orig,*rc), sig(gen,*rc)))

print('== 边框抽样（T,R,B,L 样式）')
def bs(ws, r, c):
    b = ws.cell(r,c).border
    f = lambda s: s.style if s is not None else None
    return (f(b.top), f(b.right), f(b.bottom), f(b.left))
for rc in [(1,1),(1,8),(2,1),(2,4),(3,1),(3,2),(3,3),(3,8),(81,1),(81,8)]:
    print('  r%dc%d orig %-28s gen %s' % (rc[0], rc[1], bs(orig,*rc), bs(gen,*rc)))

print('== 结构检查')
print('  存在 <fill/> 空标签:', end=' ')
import re
with zipfile.ZipFile(GEN) as z:
    sx = z.read('xl/styles.xml').decode('utf-8')
    sh = z.read('xl/worksheets/sheet1.xml').decode('utf-8')
print('<fill/>' in sx)
print('  sheet 名:', gen.title)
print('  row 82 有内容吗:', any(gen.cell(82,c).value is not None for c in range(1,9)))
print('  I 列最大:', gen.max_column)
