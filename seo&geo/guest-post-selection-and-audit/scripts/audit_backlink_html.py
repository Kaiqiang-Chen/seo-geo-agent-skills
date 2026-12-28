#!/usr/bin/env python3
"""
Generic 6-Dimension Live HTML Backlink Acceptance Auditor (Zero third-party dependencies).
Hardened against SSRF, private IP redirects, domain-stripping bugs, multi-header X-Robots-Tag,
hidden DOM elements, bare-domain anchors, and page-level robots=nofollow/none.
"""
import argparse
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
from urllib.parse import urljoin, urlparse

DEFAULT_GENERIC_ANCHORS = {
    "click here", "here", "website", "this site", "visit site", "link", "read more", "learn more", "source"
}
DEFAULT_DISCLOSURE_PATTERNS = [
    r"\bsponsored\s+post\b",
    r"\bpaid\s+partnership\b",
    r"\badvertorial\b",
    r"\bpromoted\s+content\b",
]
URL_RE = re.compile(r"https?://\S+", re.I)
BARE_DOMAIN_RE = re.compile(r"^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$", re.I)
HIDDEN_STYLE_RE = re.compile(r"(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|\s*$))", re.I)
HIDDEN_CLASSES = {"hidden", "d-none", "sr-only", "visually-hidden", "screen-reader-text", "is-hidden", "invisible"}
VOID_ELEMENTS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}


def normalize_domain(raw: str) -> str:
    s = raw.strip().lower()
    if "://" in s:
        host = (urlparse(s).hostname or "").lower()
    else:
        host = (urlparse("https://" + s).hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    return host


def validate_public_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"Unsupported URL scheme: {parsed.scheme!r}")
    host = parsed.hostname
    if not host:
        raise ValueError("Missing hostname in URL")
    if host in ("localhost",) or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError(f"Blocked non-public host: {host}")
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise ValueError(f"DNS resolution failed for {host}: {e}") from e
    pinned_ip = None
    for info in infos:
        ip_str = info[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if not ip_obj.is_global:
            raise ValueError(f"Blocked non-public IP {ip_str} for host {host}")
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


class VisibleHTMLAuditor(html.parser.HTMLParser):
    """Parses editorial content (skips script/style/template/nav/footer/header/aside, hidden DOM, sidebars/comments).
    If <article> or <main> is present, editorial links & visible text are scoped to primary content containers."""

    SKIP_TAGS = {"script", "style", "noscript", "svg", "template", "title", "nav", "footer", "header", "aside"}
    NON_EDITORIAL_TOKENS = {
        "sidebar", "widget", "comments", "comment-list", "comment-respond",
        "related-posts", "author-box", "author-bio", "site-footer", "site-header",
    }

    def __init__(self):
        super().__init__()
        self.meta_robots = []
        self.meta_authors = []
        self.links = []
        self.editorial_links = []
        self._cur_a = None
        self._skip_stack = []
        self._editorial_depth = 0
        self.has_editorial_container = False
        self.visible_chunks = []
        self.editorial_chunks = []
        self.json_ld_chunks = []
        self._in_json_ld = False

    def _is_hidden(self, tag: str, attr_map: dict) -> bool:
        if tag in self.SKIP_TAGS:
            return True
        if "hidden" in attr_map or attr_map.get("aria-hidden", "").lower() == "true":
            return True
        if HIDDEN_STYLE_RE.search(attr_map.get("style", "")):
            return True
        classes = set(attr_map.get("class", "").lower().split())
        el_id = attr_map.get("id", "").lower().strip()
        if classes & HIDDEN_CLASSES:
            return True
        if (classes & self.NON_EDITORIAL_TOKENS) or el_id in self.NON_EDITORIAL_TOKENS:
            return True
        if attr_map.get("role", "").lower() in ("navigation", "complementary", "banner", "contentinfo"):
            return True
        return False

    def handle_startendtag(self, tag, attrs):
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if t == "meta":
            name = attr_map.get("name", "").lower()
            if name in ("robots", "googlebot"):
                self.meta_robots.append(attr_map.get("content", ""))
            elif name == "author":
                self.meta_authors.append(attr_map.get("content", ""))

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if t == "script" and "ld+json" in attr_map.get("type", "").lower():
            self._in_json_ld = True

        if t == "meta":
            name = attr_map.get("name", "").lower()
            if name in ("robots", "googlebot"):
                self.meta_robots.append(attr_map.get("content", ""))
            elif name == "author":
                self.meta_authors.append(attr_map.get("content", ""))
            return

        # Void elements (img, br, hr, input, link, ...) never have closing tags; never push to skip stack
        if t in VOID_ELEMENTS:
            return

        if self._skip_stack:
            self._skip_stack.append(t)
            return
        if self._is_hidden(t, attr_map):
            self._skip_stack.append(t)
            return

        if t in ("article", "main") or attr_map.get("role", "").lower() == "main":
            self.has_editorial_container = True
            self._editorial_depth += 1

        if t == "a":
            self._cur_a = {
                "href": attr_map.get("href", "").strip(),
                "rel": attr_map.get("rel", "").lower().strip(),
                "text_parts": [],
                "in_editorial": self._editorial_depth > 0,
            }

    def handle_endtag(self, tag):
        t = tag.lower()
        if t == "script" and self._in_json_ld:
            self._in_json_ld = False
        if t in VOID_ELEMENTS:
            return
        if self._skip_stack:
            # Unwind to matching tag if unclosed nested tag occurred inside skipped block
            if t in self._skip_stack:
                while self._skip_stack:
                    popped = self._skip_stack.pop()
                    if popped == t:
                        break
            return
        if t in ("article", "main") and self._editorial_depth > 0:
            self._editorial_depth -= 1
        if t == "a" and self._cur_a is not None:
            self._cur_a["text"] = " ".join("".join(self._cur_a["text_parts"]).split())
            in_ed = self._cur_a.pop("in_editorial", False)
            del self._cur_a["text_parts"]
            self.links.append(self._cur_a)
            if in_ed:
                self.editorial_links.append(self._cur_a)
            self._cur_a = None

    def handle_data(self, data):
        if self._in_json_ld:
            self.json_ld_chunks.append(data)
        if not self._skip_stack:
            self.visible_chunks.append(data)
            if self._editorial_depth > 0:
                self.editorial_chunks.append(data)
            if self._cur_a is not None:
                self._cur_a["text_parts"].append(data)


def fetch_url(url: str, timeout: float = 15.0):
    try:
        validate_public_url(url)
    except ValueError as e:
        return 0, [], "", url, str(e)
    # Disable ambient system proxies so pinned public IP checks cannot be bypassed or broken by local proxies.
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        PinnedHTTPHandler(),
        PinnedHTTPSHandler(),
        SafeRedirectHandler(),
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        },
    )
    try:
        with opener.open(req, timeout=timeout) as resp:
            status = resp.getcode()
            x_robots_all = resp.headers.get_all("X-Robots-Tag") or []
            final_url = resp.geturl()
            body = resp.read().decode("utf-8", errors="replace")
            return status, x_robots_all, body, final_url, None
    except urllib.error.HTTPError as e:
        return e.code, [], "", url, f"HTTP {e.code}"
    except Exception as e:
        return 0, [], "", url, str(e)


def parse_robot_directives(values) -> set:
    tokens = set()
    for val in values:
        for part in re.split(r"[,;\s]+", (val or "").lower()):
            p = part.strip()
            if not p:
                continue
            tokens.add(p)
            # Handle bot-scoped directives like "googlebot:noindex" or "bingbot:nofollow"
            if ":" in p:
                after_colon = p.split(":", 1)[1].strip()
                if after_colon:
                    tokens.add(after_colon)
    return tokens


def audit_html(url: str, brand_domain: str, brand_name: str, min_links: int = 1,
               min_brand_mentions: int = 2, blocked_terms=None, disclosure_terms=None,
               generic_anchors=None, raw_html_override=None, x_robots_override=None):
    blocked_terms = [t.strip() for t in (blocked_terms or []) if t.strip()]
    disclosure_terms = [t.strip() for t in (disclosure_terms or []) if t.strip()]
    generic_set = set(DEFAULT_GENERIC_ANCHORS)
    if generic_anchors:
        generic_set |= {a.strip().lower() for a in generic_anchors if a.strip()}

    target_dom = normalize_domain(brand_domain)
    p0_failures = []
    warnings = []

    if raw_html_override is not None:
        status, x_robots_all, body, final_url, err = 200, (x_robots_override or []), raw_html_override, url, None
    else:
        status, x_robots_all, body, final_url, err = fetch_url(url)

    # Dim 1: Indexability & page-level followability
    if err or status != 200:
        p0_failures.append(f"[Dim1 Indexability] Article fetch failed: status={status}, err={err}")
        return {"url": url, "verdict": "FAIL", "p0_failures": p0_failures, "warnings": warnings}

    parser = VisibleHTMLAuditor()
    parser.feed(body)
    robot_directives = parse_robot_directives(x_robots_all + parser.meta_robots)
    bad_page_directives = robot_directives & {"noindex", "nofollow", "none"}
    if bad_page_directives:
        p0_failures.append(f"[Dim1 Indexability] Page-level robots blocks indexing/link equity: {sorted(bad_page_directives)}")

    # Dim 2: Backlink integrity (editorial links only when <article>/<main> exists; supports uppercase & protocol-relative URLs)
    scoped_links = parser.editorial_links if parser.has_editorial_container else parser.links
    matched_links = []
    for lk in scoped_links:
        raw_href = lk["href"]
        low_href = raw_href.lower()
        if low_href.startswith("//"):
            norm_href = "https:" + raw_href
        elif low_href.startswith(("http://", "https://")):
            norm_href = raw_href
        else:
            continue
        dom = normalize_domain(norm_href)
        if dom == target_dom or dom.endswith("." + target_dom):
            lk_copy = dict(lk, href=norm_href)
            matched_links.append(lk_copy)

    if len(matched_links) < min_links:
        p0_failures.append(f"[Dim2 Links] Found {len(matched_links)} visible link(s) to {target_dom}, expected >= {min_links}")

    for lk in matched_links:
        rels = set(lk["rel"].split())
        bad_rels = rels & {"nofollow", "sponsored", "ugc"}
        if bad_rels:
            p0_failures.append(f"[Dim2 Dofollow] Link {lk['href']} has disallowed rel={sorted(bad_rels)}")
        anchor_clean = lk["text"].strip()
        anchor_low = anchor_clean.lower()
        if (
            not anchor_low
            or anchor_low in generic_set
            or anchor_low.startswith(("http://", "https://"))
            or BARE_DOMAIN_RE.match(anchor_low)
        ):
            p0_failures.append(f"[Dim2 Anchor] Disallowed generic/bare-URL anchor '{anchor_clean}' -> {lk['href']}")
        if raw_html_override is None:
            t_status, _, _, t_final, t_err = fetch_url(lk["href"], timeout=10.0)
            if t_err or t_status != 200:
                p0_failures.append(f"[Dim2 Target] Destination URL returned {t_status} ({t_err}): {lk['href']}")
            else:
                final_dom = normalize_domain(t_final)
                if not (final_dom == target_dom or final_dom.endswith("." + target_dom)):
                    p0_failures.append(f"[Dim2 Target] Destination redirected off-domain to {t_final}")

    # Dim 3: Brand visibility in visible editorial text (excluding URLs; scoped to <article>/<main> when present)
    text_chunks = parser.editorial_chunks if parser.has_editorial_container else parser.visible_chunks
    visible_text = " ".join(" ".join(text_chunks).split())
    text_no_urls = URL_RE.sub(" ", visible_text)
    brand_hits = len(re.findall(re.escape(brand_name), text_no_urls, re.I)) if brand_name else 0
    if brand_name and brand_hits < min_brand_mentions:
        p0_failures.append(f"[Dim3 Brand] Visible text mentions '{brand_name}' {brand_hits} time(s), expected >= {min_brand_mentions}")

    # Dim 4: Disclosure & author attribution compliance review (informational check; ensures sponsorship/author tags match policy & local regulations)
    audit_blob = "\n".join([visible_text, " ".join(parser.meta_authors), " ".join(parser.json_ld_chunks)])
    disclosure_hits = []
    for pat in DEFAULT_DISCLOSURE_PATTERNS:
        if re.search(pat, audit_blob, re.I):
            disclosure_hits.append(pat)
    if disclosure_hits:
        warnings.append(f"[Dim4 Disclosure] Found disclosure marker(s) {disclosure_hits} — verify alignment with publisher policy & applicable ad disclosure rules")
    for term in disclosure_terms:
        if re.search(re.escape(term), audit_blob, re.I):
            p0_failures.append(f"[Dim4 Attribution] Matched custom restricted author/attribution term '{term}'")

    # Dim 5: Blocked terms in visible editorial text
    for term in blocked_terms:
        if re.search(re.escape(term), visible_text, re.I):
            p0_failures.append(f"[Dim5 Blocked] Visible text hit blocked term '{term}'")

    # Dim 6: Formatting cleanliness
    if "```" in visible_text:
        p0_failures.append("[Dim6 Formatting] Raw Markdown code fence '```' leaked into visible page text")

    verdict = "FAIL" if p0_failures else ("PASS_WITH_WARN" if warnings else "PASS")
    return {
        "url": url,
        "final_url": final_url,
        "verdict": verdict,
        "http_status": status,
        "matched_links": matched_links,
        "brand_mentions": brand_hits,
        "p0_failures": p0_failures,
        "warnings": warnings,
    }


def main():
    ap = argparse.ArgumentParser(description="6-Dimension Live HTML Backlink Acceptance Auditor")
    ap.add_argument("--url", required=True, help="Live published article URL")
    ap.add_argument("--brand-domain", required=True, help="Your target domain (e.g., brand.example)")
    ap.add_argument("--brand-name", required=True, help="Your brand name to check visible mentions")
    ap.add_argument("--min-links", type=int, default=1)
    ap.add_argument("--min-brand-mentions", type=int, default=2)
    ap.add_argument("--blocked-terms", default="", help="Comma-separated disallowed terms")
    ap.add_argument("--disclosure-terms", default="", help="Comma-separated private/author disclosure terms")
    ap.add_argument("--generic-anchors", default="", help="Extra comma-separated generic anchor terms")
    ap.add_argument("--html-file", default="", help="Optional local HTML file for offline testing")
    ap.add_argument("--json", action="store_true", help="Output JSON")
    args = ap.parse_args()

    override = None
    if args.html_file:
        with open(args.html_file, "r", encoding="utf-8") as fh:
            override = fh.read()

    res = audit_html(
        url=args.url,
        brand_domain=args.brand_domain,
        brand_name=args.brand_name,
        min_links=args.min_links,
        min_brand_mentions=args.min_brand_mentions,
        blocked_terms=args.blocked_terms.split(",") if args.blocked_terms else [],
        disclosure_terms=args.disclosure_terms.split(",") if args.disclosure_terms else [],
        generic_anchors=args.generic_anchors.split(",") if args.generic_anchors else [],
        raw_html_override=override,
    )

    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(f"=== Backlink 6-Dim Audit: {res['verdict']} ===")
        print(f"URL: {res['url']} | Links: {len(res.get('matched_links', []))} | Brand mentions: {res.get('brand_mentions', 0)}")
        for x in res["p0_failures"]:
            print(f"  [P0] {x}")
        for x in res["warnings"]:
            print(f"  [WARN] {x}")

    sys.exit(1 if res["p0_failures"] else 0)


if __name__ == "__main__":
    main()
