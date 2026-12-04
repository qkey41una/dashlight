"""生成标签用的点阵字体数据 hooks/font-data.js。

用法: uv run --with pillow tools/gen-font.py <字体文件> [字号] [输出文件] [导出名前缀]
字体用 Maple Mono（SIL OFL 协议）。输出每个 ASCII 字符的 8 位灰度位图。
"""
import base64
import sys
from PIL import Image, ImageDraw, ImageFont

font_path = sys.argv[1]
size = int(sys.argv[2]) if len(sys.argv) > 2 else 16
out_path = sys.argv[3] if len(sys.argv) > 3 else "hooks/font-lg.js"
prefix = sys.argv[4] if len(sys.argv) > 4 else "FONTLG"
font = ImageFont.truetype(font_path, size)
CW = round(font.getlength("M"))
ascent, descent = font.getmetrics()
CH = ascent + descent

data = bytearray()
for code in range(32, 127):
    img = Image.new("L", (CW, CH), 0)
    ImageDraw.Draw(img).text((0, 0), chr(code), font=font, fill=255)
    data += img.tobytes()

out = (
    "// 由 tools/gen-font.py 生成，不要手改。字体：Maple Mono（SIL OFL）。\n"
    f"export const {prefix}_W = {CW}\n"
    f"export const {prefix}_H = {CH}\n"
    f"export const {prefix}_ASCENT = {ascent}\n"
    f'export const {prefix}_B64 = "{base64.b64encode(bytes(data)).decode()}"\n'
)
open(out_path, "w").write(out)
print(f"cell {CW}x{CH}, {len(data)} bytes")
