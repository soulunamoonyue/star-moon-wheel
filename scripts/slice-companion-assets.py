from __future__ import annotations

import os
from pathlib import Path
from PIL import Image

EXPRESSIONS = [
    "smile",
    "calm",
    "surprised",
    "shy",
    "pout",
    "laugh",
    "serious",
    "aggrieved",
]

COMPANION_FILES = {
    "deepseek": ("deepseek.webp", "deepseek大肥鱼表情差分.png"),
    "gemini": ("gemini.webp", "gemini表情.png"),
    "glm": ("glm.webp", "glm表情.png"),
    "qwen": ("qwen.webp", "qwen表情差分.png"),
    "claude": ("claude.png", "claude表情.png"),
    "gpt": ("gpt.webp", "gpt表情差分.png"),
    "grok": ("grok.webp", "grok表情.png"),
    "kimi": ("kimi.webp", "kimi表情.png"),
}


def resize_to_width(img: Image.Image, target_w: int) -> Image.Image:
    w, h = img.size
    if w <= target_w:
        return img
    target_h = max(1, round(h * (target_w / w)))
    return img.resize((target_w, target_h), Image.Resampling.LANCZOS)


def resize_max_height(img: Image.Image, max_h: int) -> Image.Image:
    w, h = img.size
    if h <= max_h:
        return img
    target_w = max(1, round(w * (max_h / h)))
    return img.resize((target_w, max_h), Image.Resampling.LANCZOS)


def make_square_avatar(smile_img: Image.Image, size: int = 256) -> Image.Image:
    w, h = smile_img.size
    side = min(w, h)
    top = min(max(0, round(h * 0.04)), max(0, h - side))
    left = max(0, (w - side) // 2)
    cropped = smile_img.crop((left, top, left + side, top + side))
    return cropped.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    src_dir = repo_root.parent / "立绘插画"
    out_root = repo_root / "content" / "assets" / "companions"

    if not src_dir.exists():
        raise FileNotFoundError(f"Missing art source directory: {src_dir}")

    for comp_id, (portrait_name, sheet_name) in COMPANION_FILES.items():
        comp_out = out_root / comp_id
        comp_out.mkdir(parents=True, exist_ok=True)

        portrait_path = src_dir / portrait_name
        sheet_path = src_dir / sheet_name

        # 1. Full standing portrait
        with Image.open(portrait_path) as p_im:
            p_rgb = p_im.convert("RGBA" if "A" in p_im.getbands() else "RGB")
            p_opt = resize_max_height(p_rgb, 960)
            p_opt.save(comp_out / "portrait.webp", format="WEBP", quality=88, method=6)

        # 2. 8-expression horizontal strip
        with Image.open(sheet_path) as s_im:
            s_rgb = s_im.convert("RGB")
            w, h = s_rgb.size
            slot_w = w / len(EXPRESSIONS)
            y0 = 226
            y1 = max(y0 + 100, h - 82)

            for idx, expr in enumerate(EXPRESSIONS):
                x0 = int(idx * slot_w + slot_w * 0.024)
                x1 = int((idx + 1) * slot_w - slot_w * 0.024)
                cell = s_rgb.crop((x0, y0, x1, y1))
                cell_opt = resize_to_width(cell, 420)
                cell_opt.save(
                    comp_out / f"{expr}.webp", format="WEBP", quality=86, method=6
                )
                if expr == "smile":
                    avatar = make_square_avatar(cell_opt, 256)
                    avatar.save(
                        comp_out / "avatar.webp", format="WEBP", quality=86, method=6
                    )

        print(f"Processed companion assets: {comp_id} -> {comp_out}")


if __name__ == "__main__":
    main()
