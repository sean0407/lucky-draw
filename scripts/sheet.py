# 把版面測試的截圖拼成一張，方便逐頁看。用法：python3 scripts/sheet.py 輸出.png 高度上限 名稱...
import sys
from PIL import Image
out, cap, names = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = []
for n in names:
    i = Image.open(f'test-results/shots/{n}.png').convert('RGB')
    for y in range(0, i.height, cap): ims.append(i.crop((0, y, i.width, min(i.height, y + cap))))
S = Image.new('RGB', (sum(i.width + 12 for i in ims), max(i.height for i in ims)), (110,) * 3); x = 0
for i in ims: S.paste(i, (x, 0)); x += i.width + 12
S.save(out); print(S.size)
