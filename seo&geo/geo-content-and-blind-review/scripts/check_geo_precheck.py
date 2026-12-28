#!/usr/bin/env python3
"""
Generic GEO / SEO Content Pre-Check Gate (Zero third-party dependencies).
Supports Markdown & HTML drafts:
- SEO title / description length bounds (YAML frontmatter + HTML <title>/<meta description>)
- First data table placement (ignores fenced code blocks)
- Brand attribution scan (flags factual sentences using we/our/us without brand name; avoids US country false positives)
- Expired cutoff dates in Markdown tables (tracks cutoff/deadline headers; skips rows marked passed/expired)
- 1:1 external URL parity between body and ## References / ## Sources section (when section is present)
- HTML hygiene + custom rules JSON + SSRF-safe live HTTP 200 link validation
"""
import argparse
import datetime
import html as html_lib
import html.parser
import http.client
import ipaddress
import json
import re
import socket
import ssl
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

FACT_CUE_RE = re.compile(
    r"(\$\d+|\d+\s*%|\b\d+(?:\s*[-–]\s*\d+)?\s*(?:business\s+)?days?\b|\b\d+\s*(?:hours?|weeks?|months?|years?)\b|\bship(?:s|ped|ping)?\b|\bdeliver(?:s|ed|y)?\b|\brefunds?\b|\bwarrant(?:y|ies)\b|\bguarantees?\b|\bturnaround\b|\bpricing\b)",
    re.I,
)
# Case-sensitive on "us" to avoid flagging uppercase country code "US"
FIRST_PERSON_RE = re.compile(r"\b(?:We|we|Our|our|us)\b")
ISO_DATE_RE = re.compile(r"\b(20\d{2})-(\d{2})-(\d{2})\b")
URL_RE = re.compile(r"https?://[^\s)\"'>\]]+")
CUTOFF_CUE_RE = re.compile(r"cutoff|deadline|order\s+by|ship\s+by|截止", re.I)
STATUS_COL_RE = re.compile(r"status|state|状态", re.I)
PASSED_MARK_RE = re.compile(r"\b(?:passed|expired|archived|closed)\b|已过期|已截止", re.I)
REF_HEADING_RE = re.compile(
    r"(?im)(?:^#{2,3}\s+(?:references|sources|citations|参考来源|参考资料)\s*$|<h[23][^>]*>\s*(?:references|sources|citations|参考来源|参考资料)\s*</h[23]>)"
)
TRACKING_QUERY_KEYS = {"utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "gclid", "mc_cid", "mc_eid"}


def validate_public_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"Unsupported scheme: {parsed.scheme}")
    host = parsed.hostname
    if not host or host == "localhost" or host.endswith((".local", ".internal")):
        raise ValueError(f"Blocked non-public host: {host}")
    infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    pinned_ip = None
    for info in infos:
        ip_str = info[4][0]
        if not ipaddress.ip_address(ip_str).is_global:
            raise ValueError(f"Blocked non-public IP for host {host}")
        if pinned_ip is None:
            pinned_ip = ip_str
    if not pinned_ip:
        raise ValueError(f"No public IP resolved for {host}")
    return pinned_ip


class PinnedHTTPConnection(http.client.HTTPConnection):
    def connect(self):
        pinned_ip = validate_public_url(f"http://{self.host}:{self.port}")
        self.sock = socket.create_connection((pinned_ip, self.port), self.timeout, self.source_address)


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    def connect(self):
        pinned_ip = validate_public_url(f"https://{self.host}:{self.port}")
        raw_sock = socket.create_connection((pinned_ip, self.port), self.timeout, self.source_address)
        ctx = getattr(self, "_context", None) or ssl.create_default_context()
        self.sock = ctx.wrap_socket(raw_sock, server_hostname=self.host)


class PinnedHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(PinnedHTTPConnection, req)


class PinnedHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(PinnedHTTPSConnection, req)


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urljoin(req.full_url, newurl)
        validate_public_url(resolved)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


class _HTMLMetaParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self._in_title = False
        self.title_parts = []
        self.description = ""

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t == "title":
            self._in_title = True
        elif t == "meta":
            amap = {k.lower(): (v or "") for k, v in attrs}
            if amap.get("name", "").lower() == "description" and not self.description:
                self.description = " ".join(amap.get("content", "").split())

    def handle_startendtag(self, tag, attrs):
        if tag.lower() == "meta":
            amap = {k.lower(): (v or "") for k, v in attrs}
            if amap.get("name", "").lower() == "description" and not self.description:
                self.description = " ".join(amap.get("content", "").split())

    def handle_endtag(self, tag):
        if tag.lower() == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title_parts.append(data)


def parse_metadata(text: str):
    meta = {}
    body = text
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", text, re.S)
    if m:
        raw_fm, body = m.group(1), m.group(2)
        lines = raw_fm.splitlines()
        i = 0
        while i < len(lines):
            kv = re.match(r"^\s*([A-Za-z0-9_\-]+)\s*:\s*(.*?)\s*$", lines[i])
            if kv:
                k, v = kv.group(1), kv.group(2).strip()
                if v in (">", ">-", "|", "|-"):
                    buf = []
                    i += 1
                    while i < len(lines) and (lines[i].startswith("  ") or not lines[i].strip()):
                        if lines[i].strip():
                            buf.append(lines[i].strip())
                        i += 1
                    meta[k] = " ".join(buf)
                    continue
                meta[k] = v.strip('"').strip("'")
            i += 1

    # Also support HTML <title> and <meta name="description"> via HTMLParser (handles apostrophes safely)
    if not (meta.get("seo_title") or meta.get("title")) or not (meta.get("seo_description") or meta.get("description")):
        hp = _HTMLMetaParser()
        try:
            hp.feed(text)
        except Exception:
            pass
        if not (meta.get("seo_title") or meta.get("title")) and hp.title_parts:
            meta["seo_title"] = " ".join("".join(hp.title_parts).split())
        if not (meta.get("seo_description") or meta.get("description")) and hp.description:
            meta["seo_description"] = hp.description
    return meta, body


def strip_code_fences(text: str) -> str:
    return re.sub(r"```.*?```", " ", text, flags=re.S)


def strip_markup(text: str) -> str:
    text = strip_code_fences(text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def find_first_table_pct(body: str):
    cleaned = strip_code_fences(body)
    # Support both pipe-bordered and pipe-separated Markdown tables + HTML <table>
    md_tbl = re.search(r"(?m)^[^\n]*\|[^\n]*\n\s*\|?[\s:\-]+\|[\s:\-|]*$", cleaned)
    html_tbl = re.search(r"<table\b", cleaned, re.I)
    positions = [m.start() for m in (md_tbl, html_tbl) if m]
    if not positions:
        return None
    pos = min(positions)
    prefix_plain = strip_markup(cleaned[:pos])
    full_plain = strip_markup(cleaned)
    if not full_plain:
        return 0.0
    return round((len(prefix_plain) / len(full_plain)) * 100.0, 1)


def _split_md_row(line: str):
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


class _HTMLTableParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self._cur_table = None
        self._cur_row = None
        self._cur_cell = None

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t == "table":
            self._cur_table = []
        elif t == "tr" and self._cur_table is not None:
            self._cur_row = []
        elif t in ("th", "td") and self._cur_row is not None:
            self._cur_cell = []

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ("th", "td") and self._cur_cell is not None and self._cur_row is not None:
            self._cur_row.append(" ".join("".join(self._cur_cell).split()))
            self._cur_cell = None
        elif t == "tr" and self._cur_row is not None and self._cur_table is not None:
            if self._cur_row:
                self._cur_table.append(self._cur_row)
            self._cur_row = None
        elif t == "table" and self._cur_table is not None:
            if self._cur_table:
                self.tables.append(self._cur_table)
            self._cur_table = None

    def handle_data(self, data):
        if self._cur_cell is not None:
            self._cur_cell.append(data)


def _check_table_rows_for_expired(rows, today: datetime.date, line_hint_prefix: str = ""):
    found = []
    if not rows:
        return found
    headers = rows[0]
    cutoff_cols = {ci for ci, h in enumerate(headers) if CUTOFF_CUE_RE.search(h)}
    status_cols = {ci for ci, h in enumerate(headers) if STATUS_COL_RE.search(h)}
    for r_idx, cells in enumerate(rows[1:], 2):
        row_marked_passed = any(ci < len(cells) and PASSED_MARK_RE.search(cells[ci]) for ci in status_cols)
        if row_marked_passed:
            continue
        target_indices = set(cutoff_cols)
        if not target_indices:
            for ci, cell in enumerate(cells):
                if CUTOFF_CUE_RE.search(cell):
                    target_indices.add(ci)
                    if ci + 1 < len(cells):
                        target_indices.add(ci + 1)
        for ci in sorted(target_indices):
            if ci >= len(cells):
                continue
            cell = cells[ci]
            if PASSED_MARK_RE.search(cell):
                continue
            for ym in ISO_DATE_RE.finditer(cell):
                try:
                    dt = datetime.date(int(ym.group(1)), int(ym.group(2)), int(ym.group(3)))
                    if dt < today:
                        found.append((f"{line_hint_prefix}row{r_idx}", ym.group(0), " | ".join(cells)[:100]))
                except ValueError:
                    pass
    return found


def check_expired_table_dates(body: str, today: datetime.date):
    expired = []
    cleaned = strip_code_fences(body)
    lines = cleaned.splitlines()
    cutoff_cols = set()
    status_cols = set()
    for idx, line in enumerate(lines, 1):
        s = line.strip()
        is_table_row = "|" in s and not s.startswith("#")
        if not is_table_row:
            cutoff_cols = set()
            status_cols = set()
            continue
        if idx < len(lines) and re.match(r"^\s*\|?[\s:\-]+\|[\s:\-|]*$", lines[idx]):
            headers = _split_md_row(s)
            cutoff_cols = {ci for ci, h in enumerate(headers) if CUTOFF_CUE_RE.search(h)}
            status_cols = {ci for ci, h in enumerate(headers) if STATUS_COL_RE.search(h)}
            continue
        if re.match(r"^\s*\|?[\s:\-]+\|[\s:\-|]*$", s):
            continue
        cells = _split_md_row(s)
        row_marked_passed = any(
            ci < len(cells) and PASSED_MARK_RE.search(cells[ci]) for ci in status_cols
        )
        if row_marked_passed:
            continue
        target_indices = set(cutoff_cols)
        if not target_indices:
            for ci, cell in enumerate(cells):
                if CUTOFF_CUE_RE.search(cell):
                    target_indices.add(ci)
                    if ci + 1 < len(cells):
                        target_indices.add(ci + 1)
        for ci in sorted(target_indices):
            if ci >= len(cells):
                continue
            cell = cells[ci]
            if PASSED_MARK_RE.search(cell):
                continue
            for ym in ISO_DATE_RE.finditer(cell):
                try:
                    dt = datetime.date(int(ym.group(1)), int(ym.group(2)), int(ym.group(3)))
                    if dt < today:
                        expired.append((idx, ym.group(0), s[:100]))
                except ValueError:
                    pass
    # Also inspect HTML <table> elements for expired cutoff dates
    if re.search(r"<table\b", cleaned, re.I):
        tp = _HTMLTableParser()
        try:
            tp.feed(cleaned)
        except Exception:
            pass
        for t_idx, rows in enumerate(tp.tables, 1):
            expired.extend(_check_table_rows_for_expired(rows, today, f"html-table{t_idx}:"))
    return expired


def check_brand_attribution(body: str, brand: str):
    warnings = []
    if not brand:
        return warnings
    brand_re = re.compile(re.escape(brand), re.I)
    cleaned = strip_code_fences(body)
    plain_lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip() and not ln.strip().startswith("#")]
    for idx, ln in enumerate(plain_lines, 1):
        if ln.startswith("http"):
            continue
        # Strip markdown URLs before checking brand presence so URL slug doesn't mask missing brand name in prose
        prose_line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", ln)
        prose_line = URL_RE.sub("", prose_line)
        for sent in re.split(r"(?<=[.!?。！？])\s+", prose_line):
            if FACT_CUE_RE.search(sent) and FIRST_PERSON_RE.search(sent) and not brand_re.search(sent):
                warnings.append((idx, sent.strip()[:140]))
    return warnings


def normalize_url_key(u: str) -> str:
    clean_u = html_lib.unescape(u).rstrip(".,;:!?")
    p = urlparse(clean_u)
    host = (p.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    # Preserve non-default ports so distinct services on different ports don't collide
    netloc = host
    if p.port and p.port not in (80, 443):
        netloc = f"{host}:{p.port}"
    path = (p.path or "/").rstrip("/") or "/"
    # Strip tracking query params only; preserve semantic params (e.g. ?id=1 vs ?id=2)
    kept_q = sorted(
        (k, v)
        for k, v in parse_qsl(p.query, keep_blank_values=True)
        if k.lower() not in TRACKING_QUERY_KEYS and not k.lower().startswith("utm_")
    )
    return urlunparse(("https", netloc, path, "", urlencode(kept_q), ""))


def check_references_parity(body: str):
    m = REF_HEADING_RE.search(body)
    if not m:
        return [], []
    main_part = strip_code_fences(body[:m.start()])
    ref_part = strip_code_fences(body[m.end():])
    # Exclude internal/example placeholder links from parity errors if both sides omit them
    main_urls = {normalize_url_key(u) for u in URL_RE.findall(main_part)}
    ref_urls = {normalize_url_key(u) for u in URL_RE.findall(ref_part)}
    missing_in_refs = sorted(main_urls - ref_urls)
    extra_in_refs = sorted(ref_urls - main_urls)
    return missing_in_refs, extra_in_refs


def check_html_hygiene(body: str):
    cleaned = strip_code_fences(body)
    issues = []
    if re.search(r"<iframe\b", cleaned, re.I):
        issues.append("Found <iframe> embed (social widgets/iframes should be replaced with plain text + external link).")
    if re.search(r"&amp;amp;", cleaned):
        issues.append("Found double-escaped HTML entity '&amp;amp;'.")
    if re.search(r"<code\b", cleaned, re.I):
        issues.append("Found raw <code> tag in editorial body (verify if intentional).")
    return issues


def check_ext_links(body: str, timeout: float = 8.0):
    urls = sorted({html_lib.unescape(u).rstrip(".,;:!?") for u in URL_RE.findall(strip_code_fences(body))})
    broken = []
    checked = 0
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        PinnedHTTPHandler(),
        PinnedHTTPSHandler(),
        SafeRedirectHandler(),
    )
    for u in urls:
        parsed = urlparse(u)
        host = (parsed.hostname or "").lower()
        if host in ("example.com", "example.org", "example.net") or host.endswith(".example"):
            continue
        checked += 1
        try:
            validate_public_url(u)
            req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 GEO-Precheck/1.0"})
            with opener.open(req, timeout=timeout) as resp:
                code = resp.getcode()
                if code != 200:
                    broken.append((u, f"HTTP {code}"))
        except urllib.error.HTTPError as e:
            broken.append((u, f"HTTP {e.code}"))
        except Exception as e:
            broken.append((u, str(e)[:80]))
    return checked, broken


def main():
    ap = argparse.ArgumentParser(description="Generic GEO / SEO Content Pre-Check Gate")
    ap.add_argument("--file", required=True, help="Path to Markdown or HTML article draft")
    ap.add_argument("--brand", default="", help="Brand name used to detect vague 'we/our' fact sentences")
    ap.add_argument("--rules-json", default="", help="Optional JSON file with custom banned_patterns and forbidden_terms")
    ap.add_argument("--max-title-len", type=int, default=60)
    ap.add_argument("--max-desc-len", type=int, default=155)
    ap.add_argument("--first-table-pct", type=float, default=20.0, help="Max percentage position for first data table (default 20.0)")
    ap.add_argument("--min-words", type=int, default=600, help="Minimum word count warning threshold")
    ap.add_argument("--check-ext-links", action="store_true", help="Live-check external links return HTTP 200")
    ap.add_argument("--json", action="store_true", help="Output structured JSON report")
    args = ap.parse_args()

    path = Path(args.file)
    raw = path.read_text(encoding="utf-8")
    meta, body = parse_metadata(raw)

    p0_issues = []
    warnings = []

    # 1. SEO metadata bounds
    seo_title = meta.get("seo_title") or meta.get("title") or ""
    seo_desc = meta.get("seo_description") or meta.get("description") or ""
    if seo_title and len(seo_title) > args.max_title_len:
        p0_issues.append(f"seo_title too long: {len(seo_title)} > {args.max_title_len} chars")
    if seo_desc and len(seo_desc) > args.max_desc_len:
        p0_issues.append(f"seo_description too long: {len(seo_desc)} > {args.max_desc_len} chars")

    # 2. Word count & first table placement
    plain = strip_markup(body)
    words = len(re.findall(r"[A-Za-z0-9]+|[\u4e00-\u9fff]", plain))
    if words < args.min_words:
        warnings.append(f"Word/char units ({words}) below threshold ({args.min_words})")

    first_tbl_pct = find_first_table_pct(body)
    if first_tbl_pct is None:
        warnings.append("No Markdown or HTML data table detected in draft")
    elif first_tbl_pct > args.first_table_pct:
        warnings.append(f"First data table sits at {first_tbl_pct}% of body (recommended <= {args.first_table_pct}%)")

    # 3. Brand attribution ("we/our" in factual claims)
    vague_claims = check_brand_attribution(body, args.brand)
    if vague_claims:
        warnings.append(f"Found {len(vague_claims)} factual sentence(s) using we/our without brand name '{args.brand}'")

    # 4. Expired cutoff dates
    expired = check_expired_table_dates(body, datetime.date.today())
    for ln, dt_s, snippet in expired:
        p0_issues.append(f"Expired cutoff date {dt_s} at line {ln}: {snippet}")

    # 5. References 1:1 parity (when ## References section exists)
    miss_ref, extra_ref = check_references_parity(body)
    for u in miss_ref:
        p0_issues.append(f"Inline external URL missing from References section: {u}")
    for u in extra_ref:
        warnings.append(f"URL listed in References section but not cited inline: {u}")

    # 6. HTML hygiene
    for h_issue in check_html_hygiene(body):
        p0_issues.append(h_issue)

    # 7. Custom rules JSON
    if args.rules_json:
        rules = json.loads(Path(args.rules_json).read_text(encoding="utf-8"))
        for term in rules.get("forbidden_terms", []):
            if term and term.lower() in raw.lower():
                p0_issues.append(f"Forbidden term hit: '{term}'")
        for pat_obj in rules.get("banned_patterns", []):
            pat = pat_obj.get("pattern", "")
            sev = (pat_obj.get("severity") or "P0").upper()
            name = pat_obj.get("name") or pat
            if pat and re.search(pat, raw, re.I):
                msg = f"Rule '{name}' matched pattern /{pat}/"
                if sev == "P0":
                    p0_issues.append(msg)
                else:
                    warnings.append(msg)

    # 8. Optional live external links check
    ext_checked, ext_broken = 0, []
    if args.check_ext_links:
        ext_checked, ext_broken = check_ext_links(body)
        for u, err in ext_broken:
            p0_issues.append(f"External link failed HTTP 200 ({err}): {u}")

    verdict = "FAIL" if p0_issues else ("PASS_WITH_WARN" if warnings else "PASS")
    result = {
        "file": str(path),
        "verdict": verdict,
        "words": words,
        "seo_title_len": len(seo_title),
        "seo_description_len": len(seo_desc),
        "first_table_pct": first_tbl_pct,
        "vague_first_person_samples": vague_claims[:10],
        "ext_links_checked": ext_checked,
        "p0_issues": p0_issues,
        "warnings": warnings,
    }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f"=== GEO Pre-Check: {verdict} ({path.name}) ===")
        print(f"Words: {words} | Title: {len(seo_title)} chars | Desc: {len(seo_desc)} chars | First table: {first_tbl_pct}%")
        if p0_issues:
            print("P0 Blockers:")
            for x in p0_issues:
                print(f"  [P0] {x}")
        if warnings:
            print("Warnings:")
            for x in warnings:
                print(f"  [WARN] {x}")
        if vague_claims:
            print("Sample vague first-person factual sentences (replace we/our with brand name):")
            for ln, s in vague_claims[:5]:
                print(f"  L{ln}: {s}")

    sys.exit(1 if p0_issues else 0)


if __name__ == "__main__":
    main()
