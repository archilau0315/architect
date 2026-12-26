# 把 PNG 转成标准 Windows 图标（.ico），供快捷方式使用
# 依赖 Pillow；小尺寸写标准位图帧，256 写 PNG 帧（由 Pillow 自动处理）
import sys
from PIL import Image

SIZES = [16, 24, 32, 48, 64, 128, 256]


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: python make-icon.py <source.png> <out.ico>")
        return 2

    source, target = sys.argv[1], sys.argv[2]
    with Image.open(source) as img:
        # 统一成 RGBA，保留透明背景
        base = img.convert("RGBA")
        base.save(target, format="ICO", sizes=[(s, s) for s in SIZES])

    with open(target, "rb") as f:
        header = f.read(6)
    count = int.from_bytes(header[4:6], "little")
    print(f"ico written: {target} frames={count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
