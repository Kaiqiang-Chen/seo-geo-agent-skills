import argparse
import json
import shutil
from pathlib import Path
from urllib.parse import urlparse

# Strict allowlist of template files so credentials/snapshots/reports left in the template dir are NEVER copied.
TEMPLATE_ALLOWLIST = [
    ".gitignore",
    "app.mjs",
    "company.json",
    "core.mjs",
    "core.test.mjs",
    "daily-demo.json",
    "daily.mjs",
    "daily.test.mjs",
    "demo.json",
    "index.html",
    "report-state.mjs",
    "server.mjs",
    "style.css",
    "sync-gsc.mjs",
    "sync.test.mjs",
    "validate.mjs",
]

p = argparse.ArgumentParser()
p.add_argument("--dest", required=True)
p.add_argument("--company", required=True)
p.add_argument("--domain", required=True)
p.add_argument("--brand-pattern", required=True)
p.add_argument("--timezone", default="UTC", help="业务报告时区，默认 UTC（如 America/Los_Angeles、Asia/Shanghai）")
a = p.parse_args()
dest = Path(a.dest).expanduser().resolve()
domain = a.domain.strip().lower()
if urlparse("https://" + domain).hostname != domain or any(x in domain for x in "/?#@:"):
    p.error("--domain 只填域名，例如 brand.example")
if dest.exists():
    p.error("目标已存在；请选择新目录，避免覆盖")

tpl_dir = Path(__file__).resolve().parents[1] / "assets" / "template"
dest.mkdir(parents=True, exist_ok=False)
for rel in TEMPLATE_ALLOWLIST:
    src = tpl_dir / rel
    if src.is_file():
        shutil.copy2(src, dest / rel)

f = dest / "company.json"
c = json.loads(f.read_text(encoding="utf-8"))
# Reset company-specific & sensitive fields cleanly so nothing from a prior tenant leaks over.
c.update(
    company=a.company,
    domain=domain,
    brandPattern=a.brand_pattern,
    reportTimezone=a.timezone,
    recentPageChanges=[],
    disabledModules=[],
)
c.pop("channelGroups", None)
c["gsc"]["property"] = "sc-domain:" + domain
if isinstance(c.get("daily"), dict):
    c["daily"]["dashboardUrl"] = "http://127.0.0.1:8787"
    if isinstance(c["daily"].get("delivery"), dict):
        c["daily"]["delivery"].update(enabled=False, provider="none", recipients=[])
    if isinstance(c["daily"].get("schedule"), dict):
        c["daily"]["schedule"].update(enabled=False, timezone=a.timezone)
f.write_text(json.dumps(c, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(
    f"已创建：{dest}（时区：{a.timezone}；如需更改可编辑 company.json）\n"
    f'运行：cd "{dest}" && node server.mjs\n'
    "当前为虚构演示；接入真实数据前阅读 Skill 的数据契约。"
)
