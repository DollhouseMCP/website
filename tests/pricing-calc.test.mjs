import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  formatCurrency,
  buildSignupUrl,
  parseSeatInput,
  calculateBundle: calculateBundleForAvailability,
} = require("../assets/js/pricing-calc.js");

const MODULES = [
  {
    id: "dollhouse-mcp",
    name: "DollhouseMCP Team",
    planKey: "team",
    priceAnnual: 20,
    priceMonthly: 25,
    status: "early_access",
    statusLabel: "Early access",
  },
  {
    id: "supervision-gateway",
    name: "Dollhouse AI Supervision Gateway",
    planKey: "supervision-gateway",
    priceAnnual: 34,
    priceMonthly: 42.5,
    status: "early_access",
    statusLabel: "Early access",
  },
  {
    id: "mcp-aql-adapters",
    name: "MCP-AQL Hosted Adapters",
    planKey: "mcp-aql-adapters",
    priceAnnual: 8,
    priceMonthly: 10,
    status: "coming_soon",
    statusLabel: "Coming soon",
  },
];

const RULES = {
  twoDiscount: 10,
  threeAnnual: 52,
  threeMonthly: 65,
  threeName: "Business Bundle",
  threePlanKey: "business-bundle",
  enterpriseThreshold: 100,
  trialDays: 30,
  defaultSeats: 10,
};

const SIGNUP_BASE = "https://mcp.dollhousemcp.com/signup";
const PRO_TRIAL = { planKey: "pro", label: "Start free 30-day Pro trial" };
const PRO_WAITLIST = {
  href: "mailto:contact@dollhousemcp.com?subject=DollhouseMCP%20Pro%20Waitlist",
  label: "Join Pro waitlist",
};

const calculateBundle = (input) => calculateBundleForAvailability({
  signupBase: SIGNUP_BASE,
  fallbackCta: PRO_TRIAL,
  ...input,
});

test("formatCurrency formats whole dollars and fractional cents cleanly", () => {
  assert.equal(formatCurrency(20), "$20");
  assert.equal(formatCurrency(42.5), "$42.50");
  assert.equal(formatCurrency(48.6), "$48.60");
  assert.equal(formatCurrency(2400), "$2,400");
});

test("parseSeatInput handles blank, invalid, scientific notation, and clamped bounds", () => {
  assert.deepEqual(parseSeatInput(""), { status: "empty", seats: null });
  assert.deepEqual(parseSeatInput("   "), { status: "empty", seats: null });
  assert.deepEqual(parseSeatInput("1e3"), { status: "invalid", seats: null });
  assert.deepEqual(parseSeatInput("-5"), { status: "invalid", seats: null });
  assert.deepEqual(parseSeatInput("abc"), { status: "invalid", seats: null });
  assert.deepEqual(parseSeatInput("0"), { status: "clamped", seats: 1 });
  assert.deepEqual(parseSeatInput("999"), { status: "clamped", seats: 500 });
  assert.deepEqual(parseSeatInput("25"), { status: "valid", seats: 25 });
});

test("0 selected modules prompts selection and links to Pro trial", () => {
  const res = calculateBundle({
    selectedModules: [],
    interval: "annual",
    seats: 10,
    fullBundleCount: 3,
    rules: RULES,
  });

  assert.equal(res.perSeat, 0);
  assert.equal(res.monthlyTotal, 0);
  assert.equal(res.selectedSummary, "None selected");
  assert.equal(res.ctaHref, "https://mcp.dollhousemcp.com/signup?plan=pro&interval=annual");
  assert.match(res.ctaLabel, /30-day Pro trial/);
});

test("pre-cutover estimates and empty selections keep the waitlist across billing intervals", () => {
  const upcoming = MODULES.map((item) => ({
    ...item,
    status: "coming_soon",
    statusLabel: "Coming soon",
  }));

  for (const interval of ["annual", "monthly"]) {
    for (let mask = 0; mask < 2 ** upcoming.length; mask += 1) {
      const res = calculateBundleForAvailability({
        selectedModules: upcoming.filter((_, index) => mask & (1 << index)),
        interval,
        seats: 10,
        businessStatus: "coming_soon",
        fallbackCta: PRO_WAITLIST,
        rules: RULES,
      });

      assert.equal(res.ctaHref, PRO_WAITLIST.href);
      assert.equal(res.ctaLabel, PRO_WAITLIST.label);
      assert.match(res.microcopy, /coming soon/i);
    }
  }
});

test("1 module uses list price and reflects early_access status accurately", () => {
  const res = calculateBundle({
    selectedModules: [MODULES[0]],
    interval: "annual",
    seats: 10,
    fullBundleCount: 3,
    rules: RULES,
  });

  assert.equal(res.perSeat, 20);
  assert.equal(res.savingsPerSeat, 0);
  assert.equal(res.monthlyTotal, 200);
  assert.equal(res.annualTotal, 2400);
  assert.equal(
    res.ctaHref,
    "https://mcp.dollhousemcp.com/signup?plan=team&interval=annual&seats=10&intent=early-access"
  );
  assert.match(res.statusNote, /DollhouseMCP Team \(Early access\)/);
});

test("2 modules apply 10% bundle discount and encode bundle-a+b plan key", () => {
  const annual = calculateBundle({
    selectedModules: [MODULES[0], MODULES[1]],
    interval: "annual",
    seats: 10,
    fullBundleCount: 3,
    rules: RULES,
  });

  assert.equal(annual.subtotalPerSeat, 54);
  assert.equal(Math.round(annual.perSeat * 100) / 100, 48.6);
  assert.equal(Math.round(annual.savingsPerSeat * 100) / 100, 5.4);
  assert.equal(annual.perSeatFormatted, "$48.60");
  assert.equal(
    annual.ctaHref,
    "https://mcp.dollhousemcp.com/signup?plan=bundle-team%2Bsupervision-gateway&interval=annual&seats=10&intent=early-access"
  );

  const monthly = calculateBundle({
    selectedModules: [MODULES[0], MODULES[2]],
    interval: "monthly",
    seats: 5,
    fullBundleCount: 3,
    rules: RULES,
  });
  assert.equal(monthly.subtotalPerSeat, 35);
  assert.equal(Math.round(monthly.perSeat * 100) / 100, 31.5);
  assert.match(monthly.totalLine, /billed monthly/);
});

test("all calculable modules trigger Business Bundle rate on annual and monthly", () => {
  const annual = calculateBundle({
    selectedModules: MODULES,
    interval: "annual",
    seats: 10,
    fullBundleCount: 3,
    rules: RULES,
  });
  assert.equal(annual.subtotalPerSeat, 62);
  assert.equal(annual.perSeat, 52);
  assert.equal(annual.savingsPerSeat, 10);
  assert.equal(annual.monthlyTotal, 520);
  assert.equal(annual.annualTotal, 6240);
  assert.equal(annual.planKey, "business-bundle");

  const monthly = calculateBundle({
    selectedModules: MODULES,
    interval: "monthly",
    seats: 10,
    fullBundleCount: 3,
    rules: RULES,
  });
  assert.equal(monthly.subtotalPerSeat, 77.5);
  assert.equal(monthly.perSeat, 65);
  assert.equal(monthly.savingsPerSeat, 12.5);
  assert.equal(monthly.monthlyTotal, 650);
});

test("respects dynamic fullBundleCount when more than 3 calculable modules exist", () => {
  const threeOfFour = calculateBundle({
    selectedModules: MODULES,
    interval: "annual",
    seats: 10,
    fullBundleCount: 4,
    rules: RULES,
  });
  // Only 3 of 4 selected -> 10% bundle discount instead of full-bundle flat rate
  assert.equal(Math.round(threeOfFour.perSeat * 100) / 100, 55.8);
  assert.match(threeOfFour.tierLabel, /3-tool bundle/);
});

test("blank seats avoids flashing default total while keeping per-seat math visible", () => {
  const res = calculateBundle({
    selectedModules: [MODULES[0]],
    interval: "annual",
    seats: null,
    fullBundleCount: 3,
    rules: RULES,
  });

  assert.equal(res.perSeat, 20);
  assert.equal(res.monthlyTotal, null);
  assert.equal(res.isEnterprise, false);
  assert.match(res.totalLine, /Enter a team size/);
});

test("enterprise threshold switches CTA to sales mailto at 100+ seats", () => {
  const below = calculateBundleForAvailability({
    selectedModules: MODULES,
    interval: "annual",
    seats: 99,
    fullBundleCount: 3,
    fallbackCta: PRO_WAITLIST,
    rules: RULES,
  });
  assert.equal(below.isEnterprise, false);
  assert.equal(below.ctaHref, PRO_WAITLIST.href);

  const atThreshold = calculateBundleForAvailability({
    selectedModules: MODULES,
    interval: "annual",
    seats: 100,
    fullBundleCount: 3,
    fallbackCta: PRO_WAITLIST,
    rules: RULES,
  });
  assert.equal(atThreshold.isEnterprise, true);
  assert.match(atThreshold.ctaHref, /^mailto:contact@dollhousemcp\.com\?subject=/);
  assert.match(atThreshold.ctaLabel, /100\+ seats/);
});

test("cutover offers the live Pro trial when a selection is still coming soon", () => {
  const team = { ...MODULES[0], status: "coming_soon", statusLabel: "Coming soon" };
  const res = calculateBundle({ selectedModules: [team], interval: "monthly", seats: 10 });
  assert.equal(res.ctaHref, `${SIGNUP_BASE}?plan=pro&interval=monthly`);
  assert.equal(res.ctaLabel, PRO_TRIAL.label);
  assert.match(res.statusNote, /DollhouseMCP Team \(Coming soon\)/);
});

test("a coming-soon Business Bundle is gated even if its modules are live", () => {
  const res = calculateBundle({
    selectedModules: MODULES.map((item) => ({ ...item, status: "live" })),
    businessStatus: "coming_soon",
    interval: "annual",
    seats: 10,
    rules: RULES,
  });
  assert.equal(res.ctaHref, `${SIGNUP_BASE}?plan=pro&interval=annual`);
  assert.match(res.statusNote, /Business Bundle is coming soon/);
});

test("live-only selection omits early-access intent from signup URL", () => {
  const liveModule = { ...MODULES[0], status: "live", statusLabel: "Available now" };
  const res = calculateBundle({
    selectedModules: [liveModule],
    interval: "annual",
    seats: 5,
    fullBundleCount: 3,
    rules: RULES,
  });

  assert.equal(res.statusNote, "");
  assert.equal(
    res.ctaHref,
    "https://mcp.dollhousemcp.com/signup?plan=team&interval=annual&seats=5"
  );
  assert.equal(res.ctaLabel, "Continue with selected plan");
});

test("buildSignupUrl omits empty parameters", () => {
  const url = buildSignupUrl("https://mcp.dollhousemcp.com/signup", {
    plan: "pro",
    interval: "annual",
    intent: "",
    seats: undefined,
  });
  assert.equal(url, "https://mcp.dollhousemcp.com/signup?plan=pro&interval=annual");
});
