/**
 * Pure pricing and bundle calculation helpers for dollhousemcp.com.
 *
 * Signup query-parameter contract (mcp.dollhousemcp.com/signup):
 *   ?plan=<plan_key>&interval=<annual|monthly>[&seats=<N>][&intent=<early-access|beta>]
 *
 * For 2-module calculator selections, `plan` is encoded as `bundle-<key1>+<key2>`
 * (serialized by URLSearchParams with `%2B`). YAML `cta_url` / `early_access_url`
 * values act as the progressive-enhancement no-JS fallback.
 */
((root) => {
  const DEFAULT_MIN_SEATS = 1;
  const DEFAULT_MAX_SEATS = 500;

  const formatCurrency = (amount) => {
    const rounded = Math.round(amount * 100) / 100;
    const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.001;
    return rounded.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: isWhole ? 0 : 2,
    });
  };

  const buildSignupUrl = (base, params) => {
    try {
      const url = new URL(base);
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && String(value) !== "") {
          url.searchParams.set(key, String(value));
        }
      });
      return url.toString();
    } catch {
      return base;
    }
  };

  const parseSeatInput = (rawValue, bounds = {}) => {
    const min = bounds.min ?? DEFAULT_MIN_SEATS;
    const max = bounds.max ?? DEFAULT_MAX_SEATS;
    const text = String(rawValue ?? "").trim();

    if (text === "") {
      return { status: "empty", seats: null };
    }

    if (!/^\d+$/.test(text)) {
      return { status: "invalid", seats: null };
    }

    const parsed = Number.parseInt(text, 10);
    if (!Number.isSafeInteger(parsed) || parsed < min) {
      return { status: "clamped", seats: min };
    }

    if (parsed > max) {
      return { status: "clamped", seats: max };
    }

    return { status: "valid", seats: parsed };
  };

  const resolvePricingTier = (selectedModules, interval, fullBundleCount, rules) => {
    const count = selectedModules.length;
    const subtotalPerSeat = selectedModules.reduce((sum, item) => {
      const rate = interval === "annual" ? item.priceAnnual : item.priceMonthly;
      return sum + Number(rate || 0);
    }, 0);

    if (count === 0) {
      return {
        subtotalPerSeat: 0,
        perSeat: 0,
        tierLabel: "Pick a tool to start",
        planKey: "pro",
        isFullBundle: false,
      };
    }

    if (count === 1) {
      return {
        subtotalPerSeat,
        perSeat: subtotalPerSeat,
        tierLabel: "1 tool \u2014 Standard pricing",
        planKey: selectedModules[0].planKey,
        isFullBundle: false,
      };
    }

    const bundleThreshold = Math.max(3, Number(fullBundleCount || 3));
    if (count >= bundleThreshold) {
      const fullRate =
        interval === "annual"
          ? Number(rules.threeAnnual ?? 52)
          : Number(rules.threeMonthly ?? 65);
      const bundleName = rules.threeName || "Business Bundle";
      return {
        subtotalPerSeat,
        perSeat: fullRate,
        tierLabel: `All ${count} tools \u2014 ${bundleName}`,
        planKey: rules.threePlanKey || "business-bundle",
        isFullBundle: true,
      };
    }

    const twoDiscount = Number(rules.twoDiscount ?? 10);
    const discounted = subtotalPerSeat * (1 - twoDiscount / 100);
    const joinedKeys = selectedModules.map((item) => item.planKey).join("+");
    return {
      subtotalPerSeat,
      perSeat: discounted,
      tierLabel: `${count}-tool bundle \u2014 ${twoDiscount}% off`,
      planKey: `bundle-${joinedKeys}`,
      isFullBundle: false,
    };
  };

  const buildTotalLine = (count, seats, interval, monthlyTotal, annualTotal) => {
    if (count === 0) {
      return "Pick one or more tools on the left to estimate your team price.";
    }

    if (seats === null) {
      return "Enter a team size (1\u2013500 seats) to calculate monthly and annual totals.";
    }

    const seatWord = seats === 1 ? "seat" : "seats";
    if (interval === "annual") {
      return `${formatCurrency(monthlyTotal)} / month for ${seats} ${seatWord} (${formatCurrency(annualTotal)} billed annually)`;
    }

    return `${formatCurrency(monthlyTotal)} / month for ${seats} ${seatWord} (billed monthly)`;
  };

  const buildSavingsLine = (savingsPerSeat, seats) => {
    if (savingsPerSeat <= 0) {
      return "$0 / seat / mo";
    }

    if (seats === null) {
      return `${formatCurrency(savingsPerSeat)} / seat / mo`;
    }

    const teamSavings = savingsPerSeat * seats;
    return `${formatCurrency(savingsPerSeat)} / seat / mo (${formatCurrency(teamSavings)}/mo team savings)`;
  };

  const buildCtaDetails = (context) => {
    const {
      count,
      seats,
      interval,
      planKey,
      isFullBundle,
      isEnterprise,
      preReleaseModules,
      selectedModules,
      rules,
      signupBase,
      salesEmail,
    } = context;

    if (isEnterprise && seats !== null) {
      const names = count > 0 ? selectedModules.map((m) => m.name).join(", ") : "Enterprise Platform";
      const subject = encodeURIComponent(`DollhouseMCP Enterprise Quote (${seats} seats)`);
      const body = encodeURIComponent(
        `Hello DollhouseMCP team,\n\nWe are interested in enterprise pricing for ${seats} seats (${interval} billing) covering: ${names}.\n`
      );
      return {
        ctaHref: `mailto:${salesEmail}?subject=${subject}&body=${body}`,
        ctaLabel: `Contact enterprise sales (${seats}+ seats)`,
      };
    }

    if (count === 0) {
      return {
        ctaHref: buildSignupUrl(signupBase, { plan: "pro", interval }),
        ctaLabel: `Start free ${rules.trialDays ?? 30}-day Pro trial`,
      };
    }

    const effectiveSeats = seats ?? Number(rules.defaultSeats ?? 10);
    const seatWord = effectiveSeats === 1 ? "seat" : "seats";
    const intent = preReleaseModules.length > 0 ? "early-access" : "";
    const ctaHref = buildSignupUrl(signupBase, {
      plan: planKey,
      interval,
      seats: effectiveSeats,
      intent,
    });

    if (preReleaseModules.length > 0) {
      return {
        ctaHref,
        ctaLabel: `Request early access (${effectiveSeats} ${seatWord})`,
      };
    }

    const planLabel = isFullBundle ? rules.threeName || "Business Bundle" : "selected plan";
    return {
      ctaHref,
      ctaLabel: `Continue with ${planLabel}`,
    };
  };

  const calculateBundle = (input) => {
    const selectedModules = input.selectedModules || [];
    const interval = input.interval === "monthly" ? "monthly" : "annual";
    const seats = input.seats === null || input.seats === undefined ? null : Number(input.seats);
    const fullBundleCount = Number(input.fullBundleCount || 3);
    const rules = input.rules || {};
    const signupBase = input.signupBase || "https://mcp.dollhousemcp.com/signup";
    const salesEmail = input.salesEmail || "contact@dollhousemcp.com";
    const enterpriseThreshold = Number(rules.enterpriseThreshold ?? 100);

    const tier = resolvePricingTier(selectedModules, interval, fullBundleCount, rules);
    const savingsPerSeat = Math.max(0, tier.subtotalPerSeat - tier.perSeat);
    const monthlyTotal = seats === null ? null : tier.perSeat * seats;
    const annualTotal = monthlyTotal === null ? null : monthlyTotal * 12;
    const isEnterprise = seats !== null && seats >= enterpriseThreshold;
    const preReleaseModules = selectedModules.filter((item) => item.status !== "live");

    const cta = buildCtaDetails({
      count: selectedModules.length,
      seats,
      interval,
      planKey: tier.planKey,
      isFullBundle: tier.isFullBundle,
      isEnterprise,
      preReleaseModules,
      selectedModules,
      rules,
      signupBase,
      salesEmail,
    });

    const statusNote =
      preReleaseModules.length > 0
        ? `Includes early-access or upcoming tools: ${preReleaseModules
            .map((item) => `${item.name} (${item.statusLabel})`)
            .join(", ")}. You can reserve early access when creating your workspace.`
        : "";

    const trialDays = Number(rules.trialDays ?? 30);
    const microcopy = isEnterprise
      ? "Volume discounts, custom contracts, and planned Enterprise options are included in custom quotes."
      : `Need an individual workspace first? Start a ${trialDays}-day free Pro trial with no credit card required.`;

    return {
      count: selectedModules.length,
      seats,
      interval,
      tierLabel: tier.tierLabel,
      planKey: tier.planKey,
      subtotalPerSeat: tier.subtotalPerSeat,
      perSeat: tier.perSeat,
      savingsPerSeat,
      monthlyTotal,
      annualTotal,
      isEnterprise,
      preReleaseModules,
      selectedSummary:
        selectedModules.length > 0
          ? selectedModules.map((item) => item.name).join(" + ")
          : "None selected",
      perSeatFormatted: formatCurrency(tier.perSeat),
      subtotalFormatted: `${formatCurrency(tier.subtotalPerSeat)} / seat / mo`,
      savingsFormatted: buildSavingsLine(savingsPerSeat, seats),
      totalLine: buildTotalLine(
        selectedModules.length,
        seats,
        interval,
        monthlyTotal,
        annualTotal
      ),
      statusNote,
      ctaHref: cta.ctaHref,
      ctaLabel: cta.ctaLabel,
      microcopy,
    };
  };

  const api = {
    formatCurrency,
    buildSignupUrl,
    parseSeatInput,
    calculateBundle,
  };

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.DollhousePricingCalc = api;
  }
})(globalThis);
