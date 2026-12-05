#!/usr/bin/env python3
"""校验生成的 xlsx 边框是否"规范"：外框闭合、内部不缺线、表头上下粗线、无双线。

用法：python3 test/borders.py [文件.xlsx]
默认校验 /tmp/gen_dec.xlsx（先跑 node test/gen_dec.js 生成）。
"""
import os
import shutil
import sys
import tempfile
import zipfile

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

SIDES = ('left', 'right', 'top', 'bottom')


def load_patched(path):
    """样例/生成文件里可能有 <fill/> 空标签，openpyxl 直接读会报错，这里补一刀。"""
    tmp = tempfile.mkdtemp()
    src = os.path.join(tmp, 'src.xlsx')
    shutil.copy(path, src)
    dst = os.path.join(tmp, 'out.xlsx')
    with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, 'w') as zo:
        for name in zi.namelist():
            data = zi.read(name)
            if name == 'xl/styles.xml':
                data = data.replace(b'<fill/>', b'<fill><patternFill patternType="none"/></fill>')
            zo.writestr(name, data)
    return load_workbook(dst)


def check(path):
    ws = load_patched(path)['工作表1']
    maxc = 8
    maxr = 0
    for r in range(1, ws.max_row + 1):
        if any(ws.cell(r, c).value not in (None, '') for c in range(1, maxc + 1)):
            maxr = r

    merged = {}
    for rng in ws.merged_cells.ranges:
        for row in ws[rng.coord]:
            for cell in row:
                merged[(cell.row, cell.column)] = rng.coord

    def edge(r, c, side):
        b = ws.cell(r, c).border
        return getattr(getattr(b, side), 'style', None)

    def drawn(r, c, side):
        """这条边最终会不会画出来（自己没设就看邻居的反向边）"""
        s = edge(r, c, side)
        if s:
            return s
        if side == 'left' and c > 1:
            return edge(r, c - 1, 'right')
        if side == 'right' and c < maxc:
            return edge(r, c + 1, 'left')
        if side == 'top' and r > 1:
            return edge(r - 1, c, 'bottom')
        if side == 'bottom' and r < maxr:
            return edge(r + 1, c, 'top')
        return None

    problems = []

    # 1) 外框四周必须闭合
    for c in range(1, maxc + 1):
        for side, r in (('top', 1), ('bottom', maxr)):
            if not drawn(r, c, side):
                problems.append('外框缺线 %s%s %s' % (get_column_letter(c), r, side))
    for r in range(1, maxr + 1):
        for side, c in (('left', 1), ('right', maxc)):
            if not drawn(r, c, side):
                problems.append('外框缺线 %s%s %s' % (get_column_letter(c), r, side))

    # 2) 内部相邻格之间不能缺线（合并区内部除外）
    for r in range(1, maxr + 1):
        for c in range(1, maxc):
            a = merged.get((r, c))
            if a and a == merged.get((r, c + 1)):
                continue
            if not drawn(r, c, 'right'):
                problems.append('内部缺竖线 %s%d|%s%d' % (get_column_letter(c), r, get_column_letter(c + 1), r))
    for c in range(1, maxc + 1):
        for r in range(1, maxr):
            a = merged.get((r, c))
            if a and a == merged.get((r + 1, c)):
                continue
            if not drawn(r, c, 'bottom'):
                problems.append('内部缺横线 %s%d/%s%d' % (get_column_letter(c), r, get_column_letter(c), r + 1))

    # 3) 每条表头行上下都应该是 medium
    headers = [r for r in range(2, maxr + 1) if ws.cell(r, 1).value == '序号']
    for r in headers:
        for side in ('top', 'bottom'):
            if edge(r, 1, side) != 'medium':
                problems.append('表头第 %d 行 %s 应为 medium，实际 %s' % (r, side, edge(r, 1, side)))

    # 4) 紧跟表头的那行不该再画上边框（否则出现双线）
    for r in headers:
        top = edge(r + 1, 1, 'top')
        if top:
            problems.append('表头下第一行 %d 重复上边框：%s' % (r + 1, top))

    print('%s：%d 行 × %d 列，%d 个合并区，表头行 %s'
          % (os.path.basename(path), maxr, maxc, len(ws.merged_cells.ranges), headers))
    if problems:
        print('  ✗ %d 处不规范' % len(problems))
        for p in problems[:12]:
            print('    -', p)
        return False
    print('  ✓ 外框闭合、内部无缺线、表头粗线整齐、无双线')
    return True


if __name__ == '__main__':
    target = sys.argv[1] if len(sys.argv) > 1 else '/tmp/gen_dec.xlsx'
    sys.exit(0 if check(target) else 1)
