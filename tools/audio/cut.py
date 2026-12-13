# Run through capture.ts. All six inputs must come from this capture.
from pathlib import Path
import sys
import subprocess as sp

out = Path(sys.argv[1])
mix = Path(sys.argv[2])
if not (out / "source.sha256").is_file():
    raise RuntimeError("Incomplete frame set")
from PIL import Image, ImageDraw, ImageFont

cuts = [
    ("finisher", 0, 8.5, "Railgun", "Charge  /  discharge  /  deck fire  /  flooding"),
    ("turrets", 0, 5, "Destroyers", "Turret recoil  /  shell impact  /  return fire"),
    (
        "escort",
        1,
        15,
        "Interceptors",
        "Catapult  /  missile exchange  /  sonic boom  /  recovery",
    ),
    ("shootdown", 0, 5, "Pursuit", "Missile hit  /  descent  /  water impact"),
    (
        "torpedo",
        0,
        6.5,
        "Torpedo",
        "Submerged launch  /  water column  /  sustained fire",
    ),
    (
        "pass",
        0,
        13.5,
        "Stealth bombers",
        "Electric hum  /  wing wash  /  release  /  heavy impact",
    ),
]
args = []
filters = []
streams = ""
for i, (name, start, d, title, desc) in enumerate(cuts):
    if any(
        not (out / name / f"{j}.jpg").is_file()
        for j in range(start * 30, int((start + d) * 30))
    ):
        raise RuntimeError("Missing frames: " + name)
    img = Image.new("RGBA", (1280, 720))
    draw = ImageDraw.Draw(img)

    def font(n):
        return ImageFont.truetype(
            "/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf", n
        )

    w = (
        int(
            max(
                draw.textlength(desc, font=font(20)),
                draw.textlength(title.upper(), font=font(32)),
            )
        )
        + 50
    )
    draw.rectangle([36, 595, 36 + w, 687], fill=(5, 20, 32, 212))
    draw.rectangle([36, 595, 39, 687], fill="#ffc677")
    draw.text((58, 607), title.upper(), font=font(32), fill="#fff5df")
    draw.text((58, 647), desc, font=font(20), fill="#b2e2eb")
    path = str(out / f"label{i}.png")
    img.save(path)
    args += [
        "-framerate",
        "30",
        "-start_number",
        str(start * 30),
        "-t",
        str(d),
        "-i",
        str(out / name / "%d.jpg"),
        "-i",
        path,
    ]
    filters.append(
        f"[{2 * i}:v]fps=30,scale=1280:720,setsar=1,setpts=PTS-STARTPTS[v{i}];[v{i}][{2 * i + 1}:v]overlay=0:0:enable='lt(t,2.8)',fade=in:d=0.13,fade=out:st={d - 0.18}:d=0.18[o{i}]"
    )
    streams += f"[o{i}]"
filters.append(streams + f"concat=n={len(cuts)}:v=1:a=0[v]")
sp.run(
    [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        *args,
        "-i",
        str(mix),
        "-filter_complex",
        ";".join(filters),
        "-map",
        "[v]",
        "-map",
        f"{2 * len(cuts)}:a",
        "-c:v",
        "libx264",
        "-crf",
        "17",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "256k",
        "-movflags",
        "+faststart",
        str(out / "reel.mp4"),
    ],
    check=True,
)
