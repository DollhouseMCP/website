#!/usr/bin/env python3
"""Validate _data/products.yml, _data/pricing.yml, CSS token hygiene, and public safety."""

import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]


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


def check_data_consistency(errors: list[str]) -> None:
    products = load_yaml(ROOT / "_data/products.yml")
    pricing = load_yaml(ROOT / "_data/pricing.yml")

    valid_statuses = set(products.get("statuses", {}).keys())
    if not valid_statuses:
        errors.append("_data/products.yml: missing `statuses` definitions")
        return

    tier_ids: set[str] = set()
    tier_plan_keys: set[str] = set()
    tiers_by_id: dict[str, dict] = {}

    for tier in pricing.get("tiers", []):
        tid = tier.get("id")
        if not tid:
            errors.append("_data/pricing.yml: tier missing `id`")
            continue
        if tid in tier_ids:
            errors.append(f"_data/pricing.yml: duplicate tier id `{tid}`")
        tier_ids.add(tid)
        tiers_by_id[tid] = tier

        status = tier.get("status")
        if status not in valid_statuses:
            errors.append(
                f"_data/pricing.yml: tier `{tid}` has unknown status `{status}`"
            )

        plan_key = tier.get("plan_key")
        if not plan_key:
            errors.append(f"_data/pricing.yml: tier `{tid}` missing `plan_key`")
        elif plan_key in tier_plan_keys:
            errors.append(f"_data/pricing.yml: duplicate tier plan_key `{plan_key}`")
        else:
            tier_plan_keys.add(plan_key)

        monthly = tier.get("price_monthly", 0)
        annual = tier.get("price_annual", 0)
        declared_pct = tier.get("annual_discount_percent")
        if monthly > 0 and declared_pct is not None:
            expected_pct = round((monthly - annual) / monthly * 100)
            if abs(expected_pct - declared_pct) > 1:
                errors.append(
                    f"_data/pricing.yml: tier `{tid}` annual_discount_percent={declared_pct} "
                    f"does not match ({monthly} -> {annual} = {expected_pct}%)"
                )

    module_ids: set[str] = set()
    calc_plan_keys: set[str] = set()
    calc_annual_sum = 0
    calc_monthly_sum = 0

    for mod in products.get("modules", []):
        mid = mod.get("id")
        if not mid:
            errors.append("_data/products.yml: module missing `id`")
            continue
        if mid in module_ids:
            errors.append(f"_data/products.yml: duplicate module id `{mid}`")
        module_ids.add(mid)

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
            monthly = mod_pricing.get("seat_monthly", 0)
            annual = mod_pricing.get("seat_annual", 0)
            declared_pct = mod_pricing.get("annual_discount_percent")
            if monthly > 0 and declared_pct is not None:
                expected_pct = round((monthly - annual) / monthly * 100)
                if abs(expected_pct - declared_pct) > 1:
                    errors.append(
                        f"_data/products.yml: module `{mid}` annual_discount_percent={declared_pct} "
                        f"does not match ({monthly} -> {annual} = {expected_pct}%)"
                    )

        if mod.get("calculator_included"):
            ckey = mod.get("calculator_plan_key") or mod.get("plan_key")
            if ckey in calc_plan_keys:
                errors.append(
                    f"_data/products.yml: duplicate calculator plan_key `{ckey}`"
                )
            calc_plan_keys.add(ckey)
            calc_annual_sum += mod_pricing.get("seat_annual", 0)
            calc_monthly_sum += mod_pricing.get("seat_monthly", 0)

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
            f"must be cheaper than à la carte annual sum ({calc_annual_sum})"
        )
    if rules.get("three_module_monthly_per_seat", 0) >= calc_monthly_sum:
        errors.append(
            f"Bundle monthly rate ({rules.get('three_module_monthly_per_seat')}) "
            f"must be cheaper than à la carte monthly sum ({calc_monthly_sum})"
        )


def check_css_tokens(errors: list[str]) -> None:
    css = (ROOT / "assets/css/atelier.css").read_text(encoding="utf-8")
    markers = [
        "/* External Mermaid styling so diagrams stay readable under strict style-src 'self' CSP. */",
        "Header product dropdown, auth CTAs, status badges, chooser & pricing",
    ]
    pure_bw = re.compile(r"#(?:fff(?:fff)?|000(?:000)?)\b", re.IGNORECASE)

    # Check the Mermaid SVG block we added
    mermaid_start = css.find(markers[0])
    mermaid_end = css.find(".prose .mermaid.zoomable")
    if mermaid_start != -1 and mermaid_end != -1:
        mermaid_section = css[mermaid_start:mermaid_end]
        for match in pure_bw.finditer(mermaid_section):
            errors.append(
                f"assets/css/atelier.css: pure black/white literal `{match.group(0)}` in Mermaid CSS block"
            )

    # Check the pricing/chooser/header block we added
    pricing_start = css.find(markers[1])
    if pricing_start != -1:
        pricing_section = css[pricing_start:]
        for match in pure_bw.finditer(pricing_section):
            errors.append(
                f"assets/css/atelier.css: pure black/white literal `{match.group(0)}` in pricing/chooser CSS block"
            )


def check_csp_strict(errors: list[str]) -> None:
    layout = (ROOT / "_layouts/default.html").read_text(encoding="utf-8")
    if "'unsafe-inline'" in layout:
        errors.append("_layouts/default.html: CSP still contains 'unsafe-inline'")


def main() -> int:
    errors: list[str] = []
    check_data_consistency(errors)
    check_css_tokens(errors)
    check_csp_strict(errors)

    if errors:
        print("Pricing/data validation failed:", file=sys.stderr)
        for err in errors:
            print(f" - {err}", file=sys.stderr)
        return 1

    print("All pricing YAML, bundle math, CSS token, and CSP checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
