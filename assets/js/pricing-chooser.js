(() => {
  const calcApi = globalThis.DollhousePricingCalc;

  const closeOpenDropdowns = (dropdowns, except) => {
    dropdowns.forEach((dropdown) => {
      if (dropdown !== except && dropdown.open) {
        dropdown.open = false;
      }
    });
  };

  const bindNavDropdown = (dropdown, allDropdowns) => {
    const summary = dropdown.querySelector("summary");

    dropdown.addEventListener("toggle", () => {
      if (dropdown.open) {
        closeOpenDropdowns(allDropdowns, dropdown);
      }
    });

    dropdown.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        dropdown.open = false;
      });
    });

    dropdown.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && dropdown.open) {
        dropdown.open = false;
        summary?.focus();
      }
    });
  };

  const initNavDropdowns = () => {
    const dropdowns = Array.from(document.querySelectorAll("[data-nav-dropdown]"));
    if (dropdowns.length === 0) {
      return;
    }

    dropdowns.forEach((dropdown) => bindNavDropdown(dropdown, dropdowns));

    document.addEventListener("click", (event) => {
      if (!(event.target instanceof Node)) {
        return;
      }
      dropdowns.forEach((dropdown) => {
        if (dropdown.open && !dropdown.contains(event.target)) {
          dropdown.open = false;
        }
      });
    });

    const siteNav = document.getElementById("site-nav");
    if (siteNav && "MutationObserver" in globalThis) {
      const observer = new MutationObserver(() => {
        if (!siteNav.classList.contains("open")) {
          closeOpenDropdowns(dropdowns, null);
        }
      });
      observer.observe(siteNav, { attributes: true, attributeFilter: ["class"] });
    }
  };

  const moveTriggerFocus = (triggers, index, key) => {
    if (key === "ArrowRight" || key === "ArrowDown") {
      triggers[(index + 1) % triggers.length].focus();
      return true;
    }
    if (key === "ArrowLeft" || key === "ArrowUp") {
      triggers[(index - 1 + triggers.length) % triggers.length].focus();
      return true;
    }
    if (key === "Home") {
      triggers.at(0)?.focus();
      return true;
    }
    if (key === "End") {
      triggers.at(-1)?.focus();
      return true;
    }
    return false;
  };

  const initSingleChooser = (chooser) => {
    const triggers = Array.from(chooser.querySelectorAll("[data-chooser-trigger]"));
    const panels = Array.from(chooser.querySelectorAll("[data-chooser-panel]"));
    const emptyPrompt = chooser.querySelector("[data-chooser-empty]");

    if (triggers.length === 0 || panels.length === 0) {
      return;
    }

    const activateChoice = (choice) => {
      if (emptyPrompt) {
        emptyPrompt.hidden = true;
      }

      triggers.forEach((trigger) => {
        const isMatch = trigger.dataset.chooserTrigger === choice;
        trigger.setAttribute("aria-expanded", isMatch ? "true" : "false");
        trigger.classList.toggle("is-selected", isMatch);
      });

      let activePanel = null;
      panels.forEach((panel) => {
        const isMatch = panel.dataset.chooserPanel === choice;
        panel.hidden = !isMatch;
        if (isMatch) {
          activePanel = panel;
        }
      });

      activePanel?.focus({ preventScroll: true });
    };

    triggers.forEach((trigger, index) => {
      trigger.addEventListener("click", () => {
        const choice = trigger.dataset.chooserTrigger;
        if (choice) {
          activateChoice(choice);
        }
      });

      trigger.addEventListener("keydown", (event) => {
        if (moveTriggerFocus(triggers, index, event.key)) {
          event.preventDefault();
        }
      });
    });
  };

  const initDeploymentChooser = () => {
    document.querySelectorAll("[data-deployment-chooser]").forEach(initSingleChooser);
  };

  const updatePriceBlock = (block, interval) => {
    const rawAmount =
      interval === "annual" ? block.dataset.priceAnnual : block.dataset.priceMonthly;
    const amount = Number(rawAmount);
    const valueEl = block.querySelector("[data-price-value]");
    if (valueEl && Number.isFinite(amount)) {
      valueEl.textContent = calcApi.formatCurrency(amount);
    }

    const noteEl = block.querySelector("[data-price-note]");
    const noteText =
      interval === "annual" ? block.dataset.annualNote : block.dataset.monthlyNote;
    if (noteEl && noteText) {
      noteEl.textContent = noteText;
    }
  };

  const updateSignupLinks = (interval) => {
    document.querySelectorAll("[data-signup-link]").forEach((link) => {
      if (!(link instanceof HTMLAnchorElement)) {
        return;
      }
      const base = link.dataset.signupBase;
      const plan = link.dataset.planKey;
      if (!base || !plan) {
        return;
      }
      link.href = calcApi.buildSignupUrl(base, {
        plan,
        interval,
        intent: link.dataset.signupIntent,
      });
    });
  };

  const readSelectedModules = (checkboxes) => {
    const selected = [];
    checkboxes.forEach((input) => {
      input.closest("[data-calc-option]")?.classList.toggle("is-checked", input.checked);
      if (!input.checked) {
        return;
      }
      selected.push({
        id: input.value,
        name: input.dataset.moduleName || input.value,
        planKey: input.dataset.planKey || input.value,
        priceAnnual: Number(input.dataset.priceAnnual || 0),
        priceMonthly: Number(input.dataset.priceMonthly || 0),
        status: input.dataset.status || "live",
        statusLabel: input.dataset.statusLabel || "Available now",
      });
    });
    return selected;
  };

  const syncPresetButtons = (presetButtons, seats, enterpriseThreshold) => {
    presetButtons.forEach((btn) => {
      const presetValue = Number.parseInt(btn.dataset.seatPreset || "0", 10);
      const isMatch =
        seats !== null &&
        (presetValue >= enterpriseThreshold
          ? seats >= enterpriseThreshold
          : seats === presetValue);
      btn.classList.toggle("is-active", isMatch);
    });
  };

  const setText = (element, text) => {
    if (element) {
      element.textContent = text;
    }
  };

  const renderCalculatorOutput = (elements, result, interval, labels) => {
    const intervalLabel =
      interval === "annual" ? labels.annualBadge : labels.monthlyBadge;
    setText(elements.intervalBadge, intervalLabel);
    setText(elements.tierName, result.tierLabel);
    setText(elements.perSeat, result.perSeatFormatted);
    setText(elements.totalLine, result.totalLine);
    setText(elements.selectedList, result.selectedSummary);
    setText(elements.subtotal, result.subtotalFormatted);
    setText(elements.savings, result.savingsFormatted);
    setText(elements.microcopy, result.microcopy);

    if (elements.statusNote) {
      elements.statusNote.textContent = result.statusNote;
      elements.statusNote.hidden = result.statusNote === "";
    }

    if (elements.enterpriseNote) {
      elements.enterpriseNote.hidden = !result.isEnterprise;
    }

    if (elements.cta instanceof HTMLAnchorElement) {
      elements.cta.href = result.ctaHref;
      elements.cta.textContent = result.ctaLabel;
    }
  };

  const createCalculatorController = (calculatorRoot) => {
    const checkboxes = Array.from(calculatorRoot.querySelectorAll("[data-calc-module]"));
    const seatInput = calculatorRoot.querySelector("[data-calc-seats]");
    const presetButtons = Array.from(calculatorRoot.querySelectorAll("[data-seat-preset]"));

    const elements = {
      tierName: calculatorRoot.querySelector("[data-calc-tier-name]"),
      intervalBadge: calculatorRoot.querySelector("[data-calc-interval-badge]"),
      perSeat: calculatorRoot.querySelector("[data-calc-per-seat]"),
      totalLine: calculatorRoot.querySelector("[data-calc-total-line]"),
      selectedList: calculatorRoot.querySelector("[data-calc-selected-list]"),
      subtotal: calculatorRoot.querySelector("[data-calc-subtotal]"),
      savings: calculatorRoot.querySelector("[data-calc-savings]"),
      statusNote: calculatorRoot.querySelector("[data-calc-status-note]"),
      enterpriseNote: calculatorRoot.querySelector("[data-calc-enterprise-note]"),
      cta: calculatorRoot.querySelector("[data-calc-cta]"),
      microcopy: calculatorRoot.querySelector("[data-calc-microcopy]"),
    };

    const rules = {
      twoDiscount: Number(calculatorRoot.dataset.twoDiscount || 10),
      threeAnnual: Number(calculatorRoot.dataset.threeAnnual || 52),
      threeMonthly: Number(calculatorRoot.dataset.threeMonthly || 65),
      threeName: calculatorRoot.dataset.threeName || "Business Bundle",
      threePlanKey: calculatorRoot.dataset.threePlanKey || "business-bundle",
      enterpriseThreshold: Number(calculatorRoot.dataset.enterpriseThreshold || 100),
      trialDays: Number(calculatorRoot.dataset.trialDays || 30),
      defaultSeats: Number(seatInput?.defaultValue || 10),
    };

    const labels = {
      annualBadge: calculatorRoot.dataset.annualBadge || "Annual billing",
      monthlyBadge: calculatorRoot.dataset.monthlyBadge || "Monthly billing",
    };

    const { signupBase, businessStatus } = calculatorRoot.dataset;
    const fallbackCta = {
      planKey: calculatorRoot.dataset.fallbackPlan,
      label: calculatorRoot.dataset.fallbackLabel,
      href: calculatorRoot.dataset.fallbackUrl,
    };
    const salesEmail = calculatorRoot.dataset.salesEmail || "contact@dollhousemcp.com";

    const update = (interval) => {
      const seatResult = calcApi.parseSeatInput(seatInput?.value ?? "");
      syncPresetButtons(presetButtons, seatResult.seats, rules.enterpriseThreshold);
      const selectedModules = readSelectedModules(checkboxes);

      const calculation = calcApi.calculateBundle({
        selectedModules,
        interval,
        seats: seatResult.seats,
        fullBundleCount: checkboxes.length,
        rules,
        signupBase,
        salesEmail,
        businessStatus,
        fallbackCta,
      });

      renderCalculatorOutput(elements, calculation, interval, labels);
    };

    const bindEvents = (getInterval) => {
      checkboxes.forEach((checkbox) => {
        checkbox.addEventListener("change", () => update(getInterval()));
      });

      seatInput?.addEventListener("input", () => update(getInterval()));
      seatInput?.addEventListener("change", () => {
        const parsed = calcApi.parseSeatInput(seatInput.value);
        if (parsed.status === "clamped" && parsed.seats !== null) {
          seatInput.value = String(parsed.seats);
        } else if (parsed.status === "invalid") {
          seatInput.value = String(rules.defaultSeats);
        }
        update(getInterval());
      });

      presetButtons.forEach((button) => {
        button.addEventListener("click", () => {
          const preset = button.dataset.seatPreset;
          if (seatInput && preset) {
            seatInput.value = preset;
            update(getInterval());
          }
        });
      });
    };

    return { update, bindEvents };
  };

  const initPricingAndCalculator = () => {
    const toggleRoot = document.querySelector("[data-billing-toggle]");
    const calculatorRoot = document.querySelector("[data-bundle-calculator]");

    if (!calcApi || (!toggleRoot && !calculatorRoot)) {
      return;
    }

    let currentInterval = calculatorRoot?.dataset.defaultInterval || "annual";
    const calculator = calculatorRoot ? createCalculatorController(calculatorRoot) : null;

    const refreshAll = () => {
      document
        .querySelectorAll("[data-price-display]")
        .forEach((block) => updatePriceBlock(block, currentInterval));
      updateSignupLinks(currentInterval);
      calculator?.update(currentInterval);
    };

    if (toggleRoot) {
      const buttons = Array.from(toggleRoot.querySelectorAll("[data-billing-interval]"));
      buttons.forEach((button) => {
        button.addEventListener("click", () => {
          const next = button.dataset.billingInterval;
          if (next !== "monthly" && next !== "annual") {
            return;
          }
          currentInterval = next;
          buttons.forEach((btn) => {
            const isActive = btn.dataset.billingInterval === currentInterval;
            btn.classList.toggle("is-active", isActive);
            btn.setAttribute("aria-pressed", isActive ? "true" : "false");
          });
          refreshAll();
        });
      });
    }

    calculator?.bindEvents(() => currentInterval);
    refreshAll();
  };

  initNavDropdowns();
  initDeploymentChooser();
  initPricingAndCalculator();
})();
