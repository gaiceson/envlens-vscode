#!/usr/bin/env python3
"""Generate EnvLens Pro Gumroad cover (1280x720), thumbnail (600x600) and quick-start PDF."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "store-assets"
OUT.mkdir(parents=True, exist_ok=True)
FONTS = Path("/workspace/.fonts")

EXTRA = str(FONTS / "Pretendard-ExtraBold.ttf")
BOLD = str(FONTS / "Pretendard-Bold.ttf")
SEMI = str(FONTS / "Pretendard-SemiBold.ttf")
MED = str(FONTS / "Pretendard-Medium.ttf")
REG = str(FONTS / "Pretendard-Regular.ttf")


def font(path, size):
    return ImageFont.truetype(path, size)


def vertical_gradient(w, h, top=(14, 24, 44), bottom=(13, 74, 96)):
    img = Image.new("RGB", (w, h), top)
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(top[0] + (bottom[0] - top[0]) * t)
        g = int(top[1] + (bottom[1] - top[1]) * t)
        b = int(top[2] + (bottom[2] - top[2]) * t)
        for x in range(w):
            px[x, y] = (r, g, b)
    return img


def glow(base, center, radius, color=(56, 189, 248), alpha=110):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = center
    d.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*color, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(radius // 2))
    base.alpha_composite(layer)


def draw_envlens_mark(draw, cx, cy, size):
    """Document card + lens ring with check mark = the EnvLens mark."""
    card = (cx - size * 0.62, cy - size * 0.52, cx + size * 0.22, cy + size * 0.56)
    draw.rounded_rectangle(card, radius=int(size * 0.14), fill=(248, 250, 252, 255))
    draw.rounded_rectangle((cx - size * 0.50, cy - size * 0.34, cx - size * 0.20, cy - size * 0.25), radius=int(size * 0.04), fill=(15, 23, 42, 240))
    draw.rounded_rectangle((cx - size * 0.50, cy - size * 0.14, cx - size * 0.02, cy - size * 0.08), radius=int(size * 0.03), fill=(100, 116, 139, 230))
    draw.rounded_rectangle((cx - size * 0.50, cy + size * 0.02, cx - size * 0.14, cy + size * 0.08), radius=int(size * 0.03), fill=(100, 116, 139, 230))
    draw.rounded_rectangle((cx - size * 0.50, cy + size * 0.18, cx - size * 0.08, cy + size * 0.24), radius=int(size * 0.03), fill=(45, 212, 191, 240))

    r = size * 0.34
    lx, ly = cx + size * 0.28, cy + size * 0.26
    draw.ellipse((lx - r, ly - r, lx + r, ly + r), fill=(14, 116, 144, 255))
    draw.ellipse((lx - r, ly - r, lx + r, ly + r), outline=(248, 250, 252, 255), width=int(size * 0.075))
    draw.line(
        [(lx - r * 0.42, ly + r * 0.02), (lx - r * 0.08, ly + r * 0.34), (lx + r * 0.46, ly - r * 0.30)],
        fill=(52, 211, 153, 255),
        width=int(size * 0.10),
        joint="curve",
    )


def make_cover():
    W, H = 1280, 720
    base = vertical_gradient(W, H).convert("RGBA")
    glow(base, (1130, 80), 400, (56, 189, 248), 110)
    glow(base, (100, 670), 340, (45, 212, 191), 75)
    glow(base, (1010, 630), 240, (52, 211, 153), 50)

    dots = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dots)
    for gx in range(40, W, 40):
        for gy in range(40, H, 40):
            dd.ellipse((gx - 1, gy - 1, gx + 1, gy + 1), fill=(148, 163, 184, 35))
    base.alpha_composite(dots)

    draw = ImageDraw.Draw(base)
    draw.rounded_rectangle((70, 92, 410, 628), radius=36, fill=(15, 23, 42, 150), outline=(148, 163, 184, 70), width=2)
    draw_envlens_mark(draw, 240, 330, 220)

    draw.text((466, 92), "V S   C O D E   /   C U R S O R   /   W I N D S U R F", font=font(SEMI, 22), fill=(147, 197, 253, 255))
    draw.text((466, 136), "EnvLens Pro", font=font(EXTRA, 96), fill=(255, 255, 255, 255))
    draw.text((470, 262), ".env Sync, Drift Guard", font=font(BOLD, 48), fill=(226, 232, 240, 255))
    draw.text((470, 320), "& Schema Validator", font=font(BOLD, 48), fill=(226, 232, 240, 255))

    draw.text((470, 400), "Catch missing variables before they hit production —", font=font(REG, 26), fill=(203, 213, 225, 255))
    draw.text((470, 436), "real-time .env drift diagnostics, code usage scan, matrix & schema.", font=font(REG, 26), fill=(203, 213, 225, 255))

    pills = ["Free .env sync", "Code usage scan", "Matrix view", ".env.schema", "Masked reports", "CI workflow"]
    px = 470
    py = 500
    for text in pills:
        f = font(SEMI, 21)
        tw = draw.textlength(text, font=f)
        w = int(tw + 34)
        if px + w > W - 44:
            px = 470
            py += 54
        draw.rounded_rectangle((px, py, px + w, py + 44), radius=22, fill=(14, 116, 144, 70), outline=(103, 232, 249, 170), width=2)
        draw.text((px + 17, py + 9), text, font=f, fill=(236, 254, 255, 255))
        px += w + 10

    badge = "$19 one-time lifetime license"
    f = font(BOLD, 24)
    tw = draw.textlength(badge, font=f)
    bx = W - tw - 78
    draw.rounded_rectangle((bx - 20, 628, W - 48, 680), radius=26, fill=(52, 211, 153, 230))
    draw.text((bx, 640), badge, font=f, fill=(6, 40, 28, 255))

    out = OUT / "envlens-pro-cover-1280x720.png"
    base.convert("RGB").save(out, "PNG", optimize=True)
    print("wrote", out)
    return base.convert("RGB")


def make_thumbnail():
    W = H = 600
    img = vertical_gradient(W, H, (14, 24, 44), (13, 74, 96)).convert("RGBA")
    glow(img, (490, 70), 270, (56, 189, 248), 120)
    glow(img, (100, 550), 250, (45, 212, 191), 80)
    draw = ImageDraw.Draw(img)
    draw_envlens_mark(draw, 300, 205, 200)
    title = "EnvLens Pro"
    f = font(EXTRA, 60)
    tw = draw.textlength(title, font=f)
    draw.text(((W - tw) / 2, 410), title, font=f, fill=(255, 255, 255, 255))
    sub = ".env Sync, Drift Guard & Schema Validator"
    f2 = font(MED, 23)
    tw2 = draw.textlength(sub, font=f2)
    draw.text(((W - tw2) / 2, 494), sub, font=f2, fill=(203, 213, 225, 255))
    out = OUT / "envlens-pro-thumbnail-600x600.png"
    img.convert("RGB").save(out, "PNG", optimize=True)
    print("wrote", out)


def make_quickstart_pdf():
    out = OUT / "EnvLens-Pro-Quickstart.pdf"
    doc = SimpleDocTemplate(
        str(out),
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title="EnvLens Pro — Quick Start & License Activation",
        author="Ohtoson",
    )
    styles = getSampleStyleSheet()
    title = ParagraphStyle("TitleX", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=24, leading=28, textColor=HexColor("#111827"), spaceAfter=4)
    sub = ParagraphStyle("SubX", parent=styles["Normal"], fontName="Helvetica", fontSize=11, leading=15, textColor=HexColor("#4b5563"), spaceAfter=14)
    h2 = ParagraphStyle("H2X", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=14, leading=18, textColor=HexColor("#0e7490"), spaceBefore=12, spaceAfter=6)
    body = ParagraphStyle("BodyX", parent=styles["Normal"], fontName="Helvetica", fontSize=10.5, leading=15, textColor=HexColor("#111827"), spaceAfter=6)
    small = ParagraphStyle("SmallX", parent=styles["Normal"], fontName="Helvetica", fontSize=9, leading=12.5, textColor=HexColor("#6b7280"))

    story = []
    story.append(Paragraph("EnvLens Pro", title))
    story.append(Paragraph("&lt;.env Sync, Drift Guard &amp; Schema Validator&gt; for VS Code, Cursor and Windsurf — Quick Start &amp; License Activation", sub))

    story.append(Paragraph("1. Install the extension", h2))
    story.append(Paragraph(
        "In VS Code (or Cursor / Windsurf) open <b>Extensions</b>, search for <b>EnvLens</b> and click <b>Install</b> — or download "
        "<b>envlens-1.0.0.vsix</b> from the GitHub releases (github.com/gaiceson/envlens-vscode/releases) or use the copy included "
        "with this purchase and install it via <b>Extensions → … → Install from VSIX…</b> "
        "(CLI: <font face='Courier'>code --install-extension envlens-1.0.0.vsix</font>).", body))

    story.append(Paragraph("2. What works for free", h2))
    story.append(Paragraph(
        "Open a project with a <font face='Courier'>.env</font> and <font face='Courier'>.env.example</font>. EnvLens compares them in real time and lists "
        "drift in the Problems panel: variables defined in <font face='Courier'>.env.example</font> but missing from <font face='Courier'>.env</font>, "
        "variables in <font face='Courier'>.env</font> not documented in <font face='Courier'>.env.example</font>, empty values, duplicate keys and "
        "real-looking secrets accidentally left in <font face='Courier'>.env.example</font>.", body))
    story.append(Paragraph(
        "EnvLens also scans your source files for <font face='Courier'>process.env.*</font>, <font face='Courier'>process.env[\"*\"]</font>, destructured "
        "<font face='Courier'>process.env</font>, <font face='Courier'>import.meta.env.*</font>, <font face='Courier'>Deno.env.get(...)</font>, "
        "<font face='Courier'>Bun.env.*</font> and Python <font face='Courier'>os.environ</font> / <font face='Courier'>os.getenv</font> usage. A variable used "
        "in code but missing from <font face='Courier'>.env</font> gets a warning right on the usage.", body))
    story.append(Paragraph(
        "Run <b>EnvLens: Generate .env.example from .env</b> to create a safe template in one click: sensitive values (tokens, passwords, API keys, "
        "credential URLs, token-like values and schema-flagged secrets) are stripped, while ordinary settings and comments are kept.", body))

    story.append(Paragraph("3. Activate EnvLens Pro", h2))
    story.append(Paragraph(
        "Your Gumroad receipt includes a unique license key. In VS Code open the Command Palette and run "
        "<b>EnvLens: Activate Pro License…</b>, paste the key and press Enter. The status bar switches to <b>EnvLens Pro</b> and every Pro feature unlocks immediately.", body))
    story.append(Paragraph(
        "EnvLens verifies the key with Gumroad's License API (api.gumroad.com) at most once every 24 hours using "
        "<font face='Courier'>increment_uses_count=false</font>. A verified license is cached for <b>7 days offline</b>: if Gumroad cannot be reached, "
        "Pro stays active during that grace period. Refunded, disputed or charged-back purchases lock immediately.", body))

    story.append(Paragraph("What your Pro license unlocks", h2))
    features = [
        ["Feature", "What it does"],
        ["Open Environment Matrix (Pro)", "Webview table of every variable across .env, .env.local, .env.development, .env.staging, .env.production and any other .env.* file — set / (empty) / missing, drift highlighting, masked sensitive values"],
        ["Validate .env.schema (Pro)", "Required variables, types (string, number, port, boolean, url, email, json, enum), regex patterns and min/max ranges — errors in the Problems panel on every environment file. Creates a starter schema from .env if none exists"],
        ["Export Safe Masking Report (Pro)", "Markdown or JSON report for your team: environment matrix, schema issues, variables used in code but missing from all env files. Raw secrets are never written"],
        ["Generate GitHub Actions Workflow (Pro)", "Writes .github/workflows/envlens.yml that runs the bundled EnvLens CLI on every push and pull request against .env.example and .env.schema"],
    ]
    table = Table(
        [[Paragraph(f"<b>{a}</b>" if i == 0 else a, body), Paragraph(f"<b>{b}</b>" if i == 0 else b, body)] for i, (a, b) in enumerate(features)],
        colWidths=[48 * mm, 120 * mm],
    )
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), HexColor("#ecfeff")),
        ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#155e75")),
        ("GRID", (0, 0), (-1, -1), 0.4, HexColor("#d1d5db")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(table)
    story.append(Spacer(1, 8))

    story.append(Paragraph(".env.schema format", h2))
    story.append(Paragraph("One variable per line — <font face='Courier'>NAME = type [required|optional] [secret] [pattern=REGEX] [min=N] [max=N]</font>.", body))
    schema_example = (
        "# EnvLens schema\n"
        "# @strict true\n"
        "NODE_ENV = enum(development,staging,production) required\n"
        "PORT = port required min=1 max=65535\n"
        "API_URL = url required\n"
        "DATABASE_URL = url required secret\n"
        "API_KEY = string required secret pattern=/^[A-Za-z0-9_-]{16,}$/\n"
        "DEBUG = boolean\n"
    )
    story.append(Paragraph(schema_example.replace("\n", "<br/>").replace("  ", "&nbsp;&nbsp;"), ParagraphStyle("CodeX", parent=body, fontName="Courier", fontSize=8.5, leading=12, leftIndent=8)))

    story.append(Paragraph("Quick command reference", h2))
    for cmd, desc in [
        ("EnvLens: Compare .env and .env.example", "Free — summary in the Output channel and notification"),
        ("EnvLens: Generate .env.example from .env", "Free — one-click safe template generation"),
        ("EnvLens: Scan Current File for Env Usage", "Free — list env variables used in the active file"),
        ("EnvLens: Refresh Diagnostics", "Free — re-run sync + code scan now"),
        ("EnvLens: Open Environment Matrix (Pro)", "Pro — multi-environment matrix webview"),
        ("EnvLens: Validate .env.schema (Pro)", "Pro — schema validation and starter schema creation"),
        ("EnvLens: Export Safe Masking Report (Pro)", "Pro — Markdown / JSON masked report"),
        ("EnvLens: Generate GitHub Actions Workflow (Pro)", "Pro — write .github/workflows/envlens.yml"),
        ("EnvLens: Activate Pro License… / Verify License Now / Remove License Key", "Manage your Gumroad license"),
    ]:
        story.append(Paragraph(f"<font face='Helvetica-Bold'>{cmd}</font> — {desc}", body))

    story.append(Paragraph("CI CLI", h2))
    story.append(Paragraph(
        "The bundled CLI <font face='Courier'>dist/envlens-cli.js</font> (also in the public repository) validates a template against a schema and scans "
        "code for undocumented variables:", body))
    story.append(Paragraph(
        "node envlens-cli.js check --schema .env.schema --env .env.example --scan-code .<br/>"
        "Options: --env (repeatable), --strict, --strict-warnings, --json, --quiet. Exit codes: 0 pass, 1 check failed, 2 usage error.",
        ParagraphStyle("CodeX2", parent=body, fontName="Courier", fontSize=8.5, leading=12, leftIndent=8)))

    story.append(Paragraph("Troubleshooting", h2))
    story.append(Paragraph("<b>\"That license key was not recognized\"</b> — copy the full key from your Gumroad receipt and check for extra spaces.", body))
    story.append(Paragraph("<b>Offline for more than 7 days</b> — connect to the internet and run <b>EnvLens: Verify License Now</b> to refresh the cache.", body))
    story.append(Paragraph("<b>A variable is flagged but is injected by the platform</b> — add its name to <font face='Courier'>envlens.ignoredVariables</font> in settings.", body))
    story.append(Paragraph("<b>Too many schema warnings</b> — mark optional variables <font face='Courier'>optional</font> or raise the schema limits.", body))

    story.append(Spacer(1, 10))
    story.append(Paragraph(
        "EnvLens is MIT-licensed open source; Pro is a one-time $19 lifetime license that unlocks the Pro features above. "
        "No telemetry. The only network call is Gumroad license verification. "
        "Product page: gaiceson.gumroad.com/l/envlens-pro · Repository: github.com/gaiceson/envlens-vscode", small))

    doc.build(story)
    print("wrote", out)


if __name__ == "__main__":
    make_cover()
    make_thumbnail()
    make_quickstart_pdf()
