import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import check_pricing_data as validator


class CheckPricingDataStorageTests(unittest.TestCase):
    def test_repository_storage_allowances_are_valid(self):
        pricing = validator.load_yaml(validator.ROOT / "_data/pricing.yml")
        products = validator.load_yaml(validator.ROOT / "_data/products.yml")
        errors: list[str] = []
        validator.check_tiers(pricing, set(products["statuses"]), errors)
        self.assertEqual(errors, [])

    def test_rejects_invalid_allowance_or_missing_scope(self):
        cases = (
            {"allowance": "2 TB", "scope": "hosted portfolio"},
            {"allowance": "0 GB", "scope": "hosted portfolio"},
            {"allowance": "1 GB"},
        )
        for storage in cases:
            with self.subTest(storage=storage):
                errors: list[str] = []
                validator.check_storage("Pro", storage, errors)
                self.assertEqual(
                    errors, ["Pro: storage requires an allowance in MB or GB and a scope"]
                )

    def test_rejects_missing_storage(self):
        errors: list[str] = []
        validator.check_storage("Free Hosted", None, errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("storage must be a mapping", errors[0])


class CheckPricingDataCspTests(unittest.TestCase):
    def test_parse_csp_directives_normalizes_case_and_whitespace(self):
        policy = (
            "Default-Src 'self'; Script-Src 'self' ; "
            "Style-Src 'self' 'unsafe-inline'; "
        )
        directives = validator.parse_csp_directives(policy)
        self.assertEqual(directives["default-src"], ["'self'"])
        self.assertEqual(directives["script-src"], ["'self'"])
        self.assertEqual(directives["style-src"], ["'self'", "'unsafe-inline'"])

    def test_validate_csp_allows_style_src_unsafe_inline_with_strict_script_src(self):
        errors: list[str] = []
        policy = (
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data: https:"
        )
        validator.validate_csp_policy("_headers", policy, errors)
        self.assertEqual(errors, [])

    def test_validate_csp_rejects_unsafe_inline_in_script_src(self):
        errors: list[str] = []
        policy = (
            "default-src 'self'; script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline'"
        )
        validator.validate_csp_policy("_headers", policy, errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("script-src", errors[0])
        self.assertIn("'unsafe-inline'", errors[0])

    def test_validate_csp_rejects_unsafe_eval_in_script_src(self):
        errors: list[str] = []
        policy = (
            "default-src 'self'; script-src 'self' 'unsafe-eval'; "
            "style-src 'self' 'unsafe-inline'"
        )
        validator.validate_csp_policy("_layouts/default.html", policy, errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("script-src", errors[0])
        self.assertIn("'unsafe-eval'", errors[0])

    def test_validate_csp_rejects_missing_script_src(self):
        errors: list[str] = []
        policy = "default-src 'self'; style-src 'self' 'unsafe-inline'"
        validator.validate_csp_policy("_headers", policy, errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("missing a `script-src` directive", errors[0])

    def test_validate_csp_rejects_unsafe_tokens_in_default_src(self):
        errors: list[str] = []
        policy = "default-src 'self' 'unsafe-inline'; script-src 'self'"
        validator.validate_csp_policy("_headers", policy, errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("default-src", errors[0])

    def test_check_csp_strict_passes_on_repository_files(self):
        errors: list[str] = []
        validator.check_csp_strict(errors)
        self.assertEqual(errors, [])

    def test_check_csp_strict_catches_regression_in_headers_and_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "_layouts").mkdir()
            (root / "_headers").write_text(
                "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'\n",
                encoding="utf-8",
            )
            (root / "_layouts/default.html").write_text(
                '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-eval\'; style-src \'self\' \'unsafe-inline\'" /></head></html>',
                encoding="utf-8",
            )
            errors: list[str] = []
            with patch.object(validator, "ROOT", root):
                validator.check_csp_strict(errors)

            self.assertEqual(len(errors), 2)
            self.assertTrue(any("_headers" in e and "'unsafe-inline'" in e for e in errors))
            self.assertTrue(
                any("_layouts/default.html" in e and "'unsafe-eval'" in e for e in errors)
            )


class CheckPricingDataInlineHygieneTests(unittest.TestCase):
    def test_template_hygiene_allows_clean_liquid_markup(self):
        html = """
        <section class="pricing-card{% if tier.featured %} is-featured{% endif %}" data-style="clean">
          <p>Use style tokens and onclick-free progressive enhancement.</p>
          <button type="button" data-billing-interval="{{ interval }}">Annual</button>
        </section>
        """
        errors: list[str] = []
        validator.check_template_inline_hygiene("pricing.html", html, errors)
        self.assertEqual(errors, [])

    def test_template_hygiene_rejects_inline_style_attribute(self):
        html = '<div class="swatch" style="color: red;">Swatch</div>'
        errors: list[str] = []
        validator.check_template_inline_hygiene("pricing.html", html, errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("inline style= attribute", errors[0])

    def test_template_hygiene_rejects_inline_script_and_style_tags(self):
        html = "<style>.a{color:red}</style><script>alert(1)</script>"
        errors: list[str] = []
        validator.check_template_inline_hygiene("pricing.html", html, errors)
        self.assertEqual(len(errors), 2)
        self.assertTrue(any("inline <style> tag" in e for e in errors))
        self.assertTrue(any("inline <script> tag" in e for e in errors))

    def test_template_hygiene_rejects_inline_event_handlers(self):
        html = '<button type="button" onclick="toggle()">Click</button><input oninput="calc()" />'
        errors: list[str] = []
        validator.check_template_inline_hygiene("pricing.html", html, errors)
        self.assertEqual(len(errors), 2)
        self.assertTrue(any("`onclick=`" in e for e in errors))
        self.assertTrue(any("`oninput=`" in e for e in errors))

    def test_js_hygiene_allows_currency_formatting_and_safe_dom_updates(self):
        js = """
        const formatted = amount.toLocaleString("en-US", {
          style: "currency",
          currency: "USD",
        });
        const only = "safe";
        element.textContent = formatted;
        element.classList.toggle("is-active", true);
        """
        errors: list[str] = []
        validator.check_js_inline_hygiene("assets/js/pricing-calc.js", js, errors)
        self.assertEqual(errors, [])

    def test_js_hygiene_rejects_inline_style_script_and_handler_patterns(self):
        cases = [
            ('el.style.display = "none";', "inline element.style mutation"),
            ('el.setAttribute("style", "color:red");', "inline style attribute via setAttribute"),
            ('el.setAttribute("onclick", "run()");', "inline on*= event handler via setAttribute"),
            ('el.innerHTML = "<span>x</span>";', "raw HTML sink"),
            ('const tag = "<script>alert(1)</script>";', "inline <script> tag"),
            ('eval("1+1");', "eval() call"),
            ('new Function("return 1")();', "new Function() call"),
        ]
        for snippet, expected in cases:
            with self.subTest(snippet=snippet):
                errors: list[str] = []
                validator.check_js_inline_hygiene("test.js", snippet, errors)
                self.assertTrue(
                    any(expected in err for err in errors),
                    f"Expected `{expected}` in {errors}",
                )

    def test_check_inline_hygiene_passes_on_repository_pricing_files(self):
        errors: list[str] = []
        validator.check_inline_hygiene(errors)
        self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
