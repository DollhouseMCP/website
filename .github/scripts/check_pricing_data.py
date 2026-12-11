#!/usr/bin/env python3
"""Validate _data/products.yml, _data/pricing.yml, CSS token hygiene, and public safety."""

import argparse
from collections import Counter
from html.parser import HTMLParser
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]

UNSAFE_SCRIPT_TOKENS = ("'unsafe-inline'", "'unsafe-eval'")

PRICING_CHOOSER_TEMPLATES = (
    "pricing.html",
    "_includes/bundle-calculator.html",
    "_includes/compare-local-hosted.html",
    "_includes/module-slot.html",
    "_includes/pricing-tier.html",
    "_includes/pricing-waitlist.html",
    "_includes/status-cta.html",
    "_includes/header.html",
    "_includes/footer.html",
)

PRICING_CHOOSER_SCRIPTS = (
    "assets/js/pricing-calc.js",
    "assets/js/pricing-chooser.js",
    "assets/js/pricing-waitlist.js",
)

FORBIDDEN_JS_PATTERNS = (
    (re.compile(r"<\s*script\b", re.IGNORECASE), "inline <script> tag"),
    (re.compile(r"\.style\.[a-zA-Z_$][a-zA-Z0-9_$]*\s*="), "inline element.style mutation"),
    (
        re.compile(r"""setAttribute\s*\(\s*["']style["']""", re.IGNORECASE),
        "inline style attribute via setAttribute",
    ),
    (
        re.compile(r"""setAttribute\s*\(\s*["']on[a-z]+["']""", re.IGNORECASE),
        "inline on*= event handler via setAttribute",
    ),
    (
        re.compile(r"\b(?:innerHTML|outerHTML)\s*="),
        "raw HTML sink (innerHTML/outerHTML)",
    ),
    (
        re.compile(r"\b(?:insertAdjacentHTML|document\.write)\s*\("),
        "raw HTML sink (insertAdjacentHTML/document.write)",
    ),
    (re.compile(r"\beval\s*\("), "eval() call"),
    (re.compile(r"\bnew\s+Function\s*\("), "new Function() call"),
)


def load_yaml(path: pathlib.Path):
    try:
        import yaml  # type: ignore

        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except ImportError:
        out = subprocess.check_output(
            [
                "ruby",
                "-ryaml",
                "-rjson",
                "-e",
                "puts JSON.generate(YAML.safe_load(File.read(ARGV[0])))",
                str(path),
            ],
            text=True,
        )
        return json.loads(out)


def check_discount_percent(
    label: str, monthly: float, annual: float, declared_pct, errors: list[str]
) -> None:
    if monthly <= 0 or declared_pct is None:
        return
    expected_pct = round((monthly - annual) / monthly * 100)
    if abs(expected_pct - declared_pct) > 1:
        errors.append(
            f"{label}: annual_discount_percent={declared_pct} "
            f"does not match ({monthly} -> {annual} = {expected_pct}%)"
        )


def check_storage(label: str, storage: object, errors: list[str]) -> None:
    if not isinstance(storage, dict):
        errors.append(f"{label}: storage must be a mapping")
        return

    allowance = re.fullmatch(r"[1-9]\d* (?:MB|GB)", str(storage.get("allowance")), re.ASCII)
    if not allowance or not storage.get("scope"):
        errors.append(f"{label}: storage requires an allowance in MB or GB and a scope")


def check_tiers(
    pricing: dict, valid_statuses: set[str], errors: list[str]
) -> dict[str, dict]:
    tiers_by_id: dict[str, dict] = {}
    seen_plan_keys: set[str] = set()

    for tier in pricing.get("tiers", []):
        tid = tier.get("id")
        if not tid:
            errors.append("_data/pricing.yml: tier missing `id`")
            continue
        if tid in tiers_by_id:
            errors.append(f"_data/pricing.yml: duplicate tier id `{tid}`")
        tiers_by_id[tid] = tier

        status = tier.get("status")
        if status not in valid_statuses:
            errors.append(
                f"_data/pricing.yml: tier `{tid}` has unknown status `{status}`"
            )

        plan_key = tier.get("plan_key")
        if not plan_key:
            errors.append(f"_data/pricing.yml: tier `{tid}` missing `plan_key`")
        elif plan_key in seen_plan_keys:
            errors.append(f"_data/pricing.yml: duplicate tier plan_key `{plan_key}`")
        else:
            seen_plan_keys.add(plan_key)

        label = f"_data/pricing.yml tier `{tid}`"
        check_storage(label, tier.get("storage"), errors)

        check_discount_percent(
            label,
            tier.get("price_monthly", 0),
            tier.get("price_annual", 0),
            tier.get("annual_discount_percent"),
            errors,
        )

    return tiers_by_id


def validate_single_module(
    mod: dict,
    valid_statuses: set[str],
    tiers_by_id: dict[str, dict],
    seen_ids: set[str],
    seen_calc_keys: set[str],
    errors: list[str],
) -> tuple[float, float]:
    mid = mod.get("id")
    if not mid:
        errors.append("_data/products.yml: module missing `id`")
        return 0.0, 0.0
    if mid in seen_ids:
        errors.append(f"_data/products.yml: duplicate module id `{mid}`")
    seen_ids.add(mid)

    status = mod.get("status")
    if status not in valid_statuses:
        errors.append(
            f"_data/products.yml: module `{mid}` has unknown status `{status}`"
        )

    linked_tier_id = mod.get("calculator_tier_id")
    if linked_tier_id and linked_tier_id not in tiers_by_id:
        errors.append(
            f"_data/products.yml: module `{mid}` calculator_tier_id `{linked_tier_id}` not found in pricing.yml"
        )

    mod_pricing = mod.get("pricing", {})
    if not mod_pricing.get("custom"):
        check_discount_percent(
            f"_data/products.yml module `{mid}`",
            mod_pricing.get("seat_monthly", 0),
            mod_pricing.get("seat_annual", 0),
            mod_pricing.get("annual_discount_percent"),
            errors,
        )

    if not mod.get("calculator_included"):
        return 0.0, 0.0

    ckey = mod.get("calculator_plan_key") or mod.get("plan_key")
    if ckey in seen_calc_keys:
        errors.append(f"_data/products.yml: duplicate calculator plan_key `{ckey}`")
    seen_calc_keys.add(ckey)
    return float(mod_pricing.get("seat_annual", 0)), float(
        mod_pricing.get("seat_monthly", 0)
    )


def check_modules(
    products: dict,
    valid_statuses: set[str],
    tiers_by_id: dict[str, dict],
    errors: list[str],
) -> tuple[float, float]:
    seen_ids: set[str] = set()
    seen_calc_keys: set[str] = set()
    calc_annual_sum = 0.0
    calc_monthly_sum = 0.0

    for mod in products.get("modules", []):
        annual, monthly = validate_single_module(
            mod, valid_statuses, tiers_by_id, seen_ids, seen_calc_keys, errors
        )
        calc_annual_sum += annual
        calc_monthly_sum += monthly

    return calc_annual_sum, calc_monthly_sum


def check_bundle_math(
    pricing: dict,
    tiers_by_id: dict[str, dict],
    calc_annual_sum: float,
    calc_monthly_sum: float,
    errors: list[str],
) -> None:
    rules = pricing.get("bundle_rules", {})
    business = tiers_by_id.get("business")
    if business:
        if business.get("price_annual") != rules.get("three_module_annual_per_seat"):
            errors.append(
                "Business tier price_annual does not match bundle_rules.three_module_annual_per_seat"
            )
        if business.get("price_monthly") != rules.get("three_module_monthly_per_seat"):
            errors.append(
                "Business tier price_monthly does not match bundle_rules.three_module_monthly_per_seat"
            )

    if rules.get("three_module_annual_per_seat", 0) >= calc_annual_sum:
        errors.append(
            f"Bundle annual rate ({rules.get('three_module_annual_per_seat')}) "
            f"must be cheaper than bought-separately annual sum ({calc_annual_sum})"
        )
    if rules.get("three_module_monthly_per_seat", 0) >= calc_monthly_sum:
        errors.append(
            f"Bundle monthly rate ({rules.get('three_module_monthly_per_seat')}) "
            f"must be cheaper than bought-separately monthly sum ({calc_monthly_sum})"
        )


class _PricingWaitlistParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.forms: list[tuple[str | None, str | None]] = []
        self.options: list[str | None] = []
        self.in_product_select = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "form" and "data-pricing-waitlist" in attributes:
            self.forms.append((attributes.get("method"), attributes.get("action")))
        elif tag == "select" and attributes.get("id") == "waitlist-product":
            self.in_product_select = True
        elif tag == "option" and self.in_product_select:
            value = attributes.get("value")
            if value != "":
                self.options.append(value)

    def handle_endtag(self, tag: str) -> None:
        if tag == "select":
            self.in_product_select = False


def active_waitlist_keys(items: list[dict], errors: list[str]) -> set[str]:
    keys: set[str] = set()
    active_keys: set[str] = set()
    for item in items:
        if "waitlist_key" not in item:
            continue
        key = item["waitlist_key"]
        if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key):
            errors.append(f"Waitlist item {item.get('id')}: invalid key {key!r}")
            continue
        if key in keys:
            errors.append(f"Duplicate waitlist key: {key}")
        keys.add(key)
        if item.get("calculator_tier_id"):
            errors.append(f"Waitlist item {key}: use the linked tier's waitlist key")
        if item.get("coming_soon_url") != f"/pricing/?plan={key}#pricing-waitlist":
            errors.append(f"Waitlist item {key}: CTA URL must preselect that key")
        if item.get("status") == "coming_soon":
            active_keys.add(key)
    return active_keys


def check_waitlist(
    items: list[dict], rendered_pricing: pathlib.Path | None, errors: list[str]
) -> None:
    active_keys = active_waitlist_keys(items, errors)
    worker_json = subprocess.check_output(
        [
            "node", "--input-type=module", "-e",
            "import {waitlistPath, waitlistProducts} from './_waitlist/worker.mjs';"
            "console.log(JSON.stringify({waitlistPath, waitlistProducts}));",
        ],
        cwd=ROOT,
        text=True,
    )
    worker = json.loads(worker_json)
    expected = Counter(active_keys)
    if Counter(worker["waitlistProducts"]) != expected:
        errors.append(f"Worker waitlist products must match active YAML keys: {sorted(active_keys)}")
    if rendered_pricing is not None:
        page = _PricingWaitlistParser()
        page.feed(rendered_pricing.read_text(encoding="utf-8"))
        if Counter(page.options) != expected:
            errors.append(f"Rendered waitlist options must match active YAML keys: {sorted(active_keys)}")
        if page.forms != [("post", worker["waitlistPath"])]:
            errors.append("Rendered waitlist form must post to the Worker route")


def check_data_consistency(errors: list[str], rendered_pricing: pathlib.Path | None) -> None:
    products = load_yaml(ROOT / "_data/products.yml")
    pricing = load_yaml(ROOT / "_data/pricing.yml")

    valid_statuses = set(products.get("statuses", {}).keys())
    if not valid_statuses:
        errors.append("_data/products.yml: missing `statuses` definitions")
        return

    tiers_by_id = check_tiers(pricing, valid_statuses, errors)
    calc_annual_sum, calc_monthly_sum = check_modules(
        products, valid_statuses, tiers_by_id, errors
    )
    check_bundle_math(pricing, tiers_by_id, calc_annual_sum, calc_monthly_sum, errors)
    check_waitlist(pricing.get("tiers", []) + products.get("modules", []), rendered_pricing, errors)


def check_css_tokens(errors: list[str]) -> None:
    css = (ROOT / "assets/css/atelier.css").read_text(encoding="utf-8")
    pure_bw = re.compile(r"#(?:fff(?:fff)?|000(?:000)?)\b", re.IGNORECASE)

    mermaid_start = css.find(
        "/* External Mermaid styling aligned with Atelier design tokens. */"
    )
    mermaid_end = css.find(".prose .mermaid.zoomable")
    if mermaid_start != -1 and mermaid_end != -1:
        for match in pure_bw.finditer(css[mermaid_start:mermaid_end]):
            errors.append(
                f"assets/css/atelier.css: pure black/white literal `{match.group(0)}` in Mermaid CSS block"
            )

    pricing_start = css.find(
        "Header product dropdown, auth CTAs, status badges, chooser & pricing"
    )
    if pricing_start != -1:
        for match in pure_bw.finditer(css[pricing_start:]):
            errors.append(
                f"assets/css/atelier.css: pure black/white literal `{match.group(0)}` in pricing/chooser CSS block"
            )


def _find_next_liquid_open(text: str, pos: int) -> tuple[int, str]:
    idx_tag = text.find("{%", pos)
    idx_var = text.find("{{", pos)
    if idx_tag == -1 and idx_var == -1:
        return -1, ""
    if idx_var == -1 or (idx_tag != -1 and idx_tag < idx_var):
        return idx_tag, "%}"
    return idx_var, "}}"


def _strip_liquid_tags(text: str) -> str:
    """Replace Liquid tags/expressions with spaces so HTMLParser inspects markup cleanly."""
    out: list[str] = []
    pos = 0
    while True:
        start, close_delim = _find_next_liquid_open(text, pos)
        if start == -1:
            out.append(text[pos:])
            return "".join(out)
        out.append(text[pos:start])
        end = text.find(close_delim, start + 2)
        if end == -1:
            out.append(text[start:])
            return "".join(out)
        out.append(" ")
        pos = end + 2


class _MetaCspExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.policies: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "meta":
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if attr_map.get("http-equiv", "").strip().lower() == "content-security-policy":
            content = attr_map.get("content", "").strip()
            if content:
                self.policies.append(content)


class _InlineHygieneParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.violations: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        if tag_lower in ("script", "style"):
            self.violations.append(f"inline <{tag_lower}> tag is not allowed")

        for raw_name, _ in attrs:
            name = raw_name.lower()
            if name == "style":
                self.violations.append(f"inline style= attribute on <{tag_lower}> is not allowed")
            elif name.startswith("on") and len(name) > 2 and name[2:].isalpha():
                self.violations.append(
                    f"inline event handler `{name}=` on <{tag_lower}> is not allowed"
                )


def parse_csp_directives(policy: str) -> dict[str, list[str]]:
    directives: dict[str, list[str]] = {}
    for raw_part in policy.split(";"):
        tokens = raw_part.strip().split()
        if not tokens:
            continue
        name = tokens[0].lower()
        directives[name] = [tok.lower() for tok in tokens[1:]]
    return directives


def extract_headers_csp(headers_text: str) -> str | None:
    prefix = "content-security-policy:"
    for line in headers_text.splitlines():
        stripped = line.strip()
        if stripped.lower().startswith(prefix):
            return stripped[len(prefix) :].strip()
    return None


def extract_meta_csp(layout_html: str) -> str | None:
    parser = _MetaCspExtractor()
    parser.feed(_strip_liquid_tags(layout_html))
    return parser.policies[0] if parser.policies else None


def validate_csp_policy(source_label: str, policy: str, errors: list[str]) -> None:
    directives = parse_csp_directives(policy)
    script_tokens = directives.get("script-src")
    if script_tokens is None:
        errors.append(f"{source_label}: CSP is missing a `script-src` directive")
        return

    for directive_name in ("script-src", "default-src"):
        tokens = directives.get(directive_name, [])
        for forbidden in UNSAFE_SCRIPT_TOKENS:
            if forbidden in tokens:
                errors.append(
                    f"{source_label}: CSP `{directive_name}` must not contain {forbidden}"
                )


def check_csp_strict(errors: list[str]) -> None:
    headers_text = (ROOT / "_headers").read_text(encoding="utf-8")
    headers_csp = extract_headers_csp(headers_text)
    if not headers_csp:
        errors.append("_headers: missing Content-Security-Policy header")
    else:
        validate_csp_policy("_headers", headers_csp, errors)

    layout_html = (ROOT / "_layouts/default.html").read_text(encoding="utf-8")
    meta_csp = extract_meta_csp(layout_html)
    if not meta_csp:
        errors.append("_layouts/default.html: missing Content-Security-Policy meta tag")
    else:
        validate_csp_policy("_layouts/default.html", meta_csp, errors)


def check_template_inline_hygiene(
    label: str, html_text: str, errors: list[str]
) -> None:
    parser = _InlineHygieneParser()
    parser.feed(_strip_liquid_tags(html_text))
    for violation in parser.violations:
        errors.append(f"{label}: {violation}")


def check_js_inline_hygiene(label: str, js_text: str, errors: list[str]) -> None:
    for pattern, description in FORBIDDEN_JS_PATTERNS:
        if pattern.search(js_text):
            errors.append(f"{label}: forbidden {description}")


def check_inline_hygiene(errors: list[str]) -> None:
    for rel_path in PRICING_CHOOSER_TEMPLATES:
        path = ROOT / rel_path
        if not path.is_file():
            errors.append(f"{rel_path}: expected pricing/chooser template is missing")
            continue
        check_template_inline_hygiene(
            rel_path, path.read_text(encoding="utf-8"), errors
        )

    for rel_path in PRICING_CHOOSER_SCRIPTS:
        path = ROOT / rel_path
        if not path.is_file():
            errors.append(f"{rel_path}: expected pricing/chooser script is missing")
            continue
        check_js_inline_hygiene(rel_path, path.read_text(encoding="utf-8"), errors)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rendered-pricing", type=pathlib.Path, help="built pricing HTML to validate")
    args = parser.parse_args()
    errors: list[str] = []
    check_data_consistency(errors, args.rendered_pricing)
    check_css_tokens(errors)
    check_csp_strict(errors)
    check_inline_hygiene(errors)

    if errors:
        print("Pricing/data validation failed:", file=sys.stderr)
        for err in errors:
            print(f" - {err}", file=sys.stderr)
        return 1

    print(
        "All pricing YAML, waitlist, bundle math, CSS token, CSP, and inline-hygiene checks passed."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
