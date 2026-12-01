(() => {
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

  const initNavDropdowns = () => {
    const dropdowns = Array.from(document.querySelectorAll("[data-nav-dropdown]"));
    if (dropdowns.length === 0) {
      return;
    }

    const closeAll = (except) => {
      dropdowns.forEach((dropdown) => {
        if (dropdown !== except && dropdown.open) {
          dropdown.open = false;
        }
      });
    };

    dropdowns.forEach((dropdown) => {
      const summary = dropdown.querySelector("summary");
      dropdown.addEventListener("toggle", () => {
        if (dropdown.open) {
          closeAll(dropdown);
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
    });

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
  };

  const initDeploymentChooser = () => {
    const choosers = document.querySelectorAll("[data-deployment-chooser]");
    choosers.forEach((chooser) => {
      const triggers = Array.from(chooser.querySelectorAll("[data-chooser-trigger]"));
      const panels = Array.from(chooser.querySelectorAll("[data-chooser-panel]"));
      const emptyPrompt = chooser.querySelector("[data-chooser-empty]");

      if (triggers.length === 0 || panels.length === 0) {
        return;
      }

      const activateChoice = (choice, shouldFocusPanel) => {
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

        if (shouldFocusPanel && activePanel) {
          activePanel.focus({ preventScroll: true });
        }
      };

      triggers.forEach((trigger, index) => {
        trigger.addEventListener("click", () => {
          const choice = trigger.dataset.chooserTrigger;
          if (choice) {
            activateChoice(choice, true);
          }
        });

        trigger.addEventListener("keydown", (event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            triggers[(index + 1) % triggers.length].focus();
            return;
          }
          if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault();
            triggers[(index - 1 + triggers.length) % triggers.length].focus();
            return;
          }
          if (event.key === "Home") {
            event.preventDefault();
            triggers[0].focus();
            return;
          }
          if (event.key === "End") {
            event.preventDefault();
            triggers[triggers.length - 1].focus();
          }
        });
      });
    });
  };

  const initPricingAndCalculator = () => {
    const toggleRoot = document.querySelector("[data-billing-toggle]");
    const calculatorRoot = document.querySelector("[data-bundle-calculator]");

    if (!toggleRoot && !calculatorRoot) {
      return;
    }

    let currentInterval = "annual";

    const updatePricingDisplays = () => {
      const priceBlocks = document.querySelectorAll("[data-price-display]");
      priceBlocks.forEach((block) => {
        const amount =
          currentInterval === "annual"
            ? Number(block.dataset.priceAnnual)
            : Number(block.dataset.priceMonthly);
        const valueEl = block.querySelector("[data-price-value]");
        if (valueEl && Number.isFinite(amount)) {
          valueEl.textContent = formatCurrency(amount);
        }

        const noteEl = block.querySelector("[data-price-note]");
        if (noteEl) {
          const noteText =
            currentInterval === "annual"
              ? block.dataset.annualNote
              : block.dataset.monthlyNote;
          if (noteText) {
            noteEl.textContent = noteText;
          }
        }
      });

      const signupLinks = document.querySelectorAll("[data-signup-link]");
      signupLinks.forEach((link) => {
        if (!(link instanceof HTMLAnchorElement)) {
          return;
        }
        const base = link.dataset.signupBase;
        const plan = link.dataset.planKey;
        const intent = link.dataset.signupIntent;
        if (!base || !plan) {
          return;
        }
        link.href = buildSignupUrl(base, {
          plan,
          interval: currentInterval,
          intent,
        });
      });
    };

    const updateCalculator = () => {
      if (!calculatorRoot) {
        return;
      }

      const checkboxes = Array.from(calculatorRoot.querySelectorAll("[data-calc-module]"));
      const seatInput = calculatorRoot.querySelector("[data-calc-seats]");
      const presetButtons = Array.from(calculatorRoot.querySelectorAll("[data-seat-preset]"));

      const tierNameEl = calculatorRoot.querySelector("[data-calc-tier-name]");
      const intervalBadgeEl = calculatorRoot.querySelector("[data-calc-interval-badge]");
      const perSeatEl = calculatorRoot.querySelector("[data-calc-per-seat]");
      const totalLineEl = calculatorRoot.querySelector("[data-calc-total-line]");
      const selectedListEl = calculatorRoot.querySelector("[data-calc-selected-list]");
      const subtotalEl = calculatorRoot.querySelector("[data-calc-subtotal]");
      const savingsEl = calculatorRoot.querySelector("[data-calc-savings]");
      const statusNoteEl = calculatorRoot.querySelector("[data-calc-status-note]");
      const enterpriseNoteEl = calculatorRoot.querySelector("[data-calc-enterprise-note]");
      const ctaEl = calculatorRoot.querySelector("[data-calc-cta]");
      const microcopyEl = calculatorRoot.querySelector("[data-calc-microcopy]");

      const twoDiscount = Number(calculatorRoot.dataset.twoDiscount || 10);
      const threeAnnual = Number(calculatorRoot.dataset.threeAnnual || 52);
      const threeMonthly = Number(calculatorRoot.dataset.threeMonthly || 65);
      const threeName = calculatorRoot.dataset.threeName || "Business Bundle";
      const threePlanKey = calculatorRoot.dataset.threePlanKey || "business-bundle";
      const enterpriseThreshold = Number(calculatorRoot.dataset.enterpriseThreshold || 100);
      const signupBase = calculatorRoot.dataset.signupBase || "https://mcp.dollhousemcp.com/signup";
      const salesEmail = calculatorRoot.dataset.salesEmail || "contact@dollhousemcp.com";

      let seats = Number.parseInt(seatInput?.value || "10", 10);
      if (!Number.isFinite(seats) || seats < 1) {
        seats = 1;
      }
      if (seats > 500) {
        seats = 500;
      }

      presetButtons.forEach((btn) => {
        const presetValue = Number.parseInt(btn.dataset.seatPreset || "0", 10);
        const isMatch =
          presetValue >= enterpriseThreshold
            ? seats >= enterpriseThreshold
            : seats === presetValue;
        btn.classList.toggle("is-active", isMatch);
      });

      const selected = [];
      checkboxes.forEach((input) => {
        const optionCard = input.closest("[data-calc-option]");
        optionCard?.classList.toggle("is-checked", input.checked);
        if (!input.checked) {
          return;
        }
        selected.push({
          id: input.value,
          name: input.dataset.moduleName || input.value,
          planKey: input.dataset.planKey || input.value,
          price:
            currentInterval === "annual"
              ? Number(input.dataset.priceAnnual || 0)
              : Number(input.dataset.priceMonthly || 0),
          status: input.dataset.status || "live",
          statusLabel: input.dataset.statusLabel || "Available now",
        });
      });

      if (intervalBadgeEl) {
        intervalBadgeEl.textContent =
          currentInterval === "annual" ? "Annual billing (20% off)" : "Monthly billing";
      }

      const count = selected.length;
      const subtotalPerSeat = selected.reduce((sum, item) => sum + item.price, 0);
      let perSeat = subtotalPerSeat;
      let tierLabel = "Select a module to begin";
      let planKey = "team";

      if (count === 1) {
        tierLabel = "1 module \u2014 List pricing";
        planKey = selected[0].planKey;
      } else if (count === 2) {
        perSeat = subtotalPerSeat * (1 - twoDiscount / 100);
        tierLabel = `2-module bundle \u2014 ${twoDiscount}% off`;
        planKey = `bundle-${selected.map((item) => item.planKey).join("+")}`;
      } else if (count >= 3) {
        perSeat = currentInterval === "annual" ? threeAnnual : threeMonthly;
        tierLabel = `All 3 modules \u2014 ${threeName}`;
        planKey = threePlanKey;
      }

      const savingsPerSeat = Math.max(0, subtotalPerSeat - perSeat);
      const monthlyTotal = perSeat * seats;
      const annualTotal = monthlyTotal * 12;
      const seatWord = seats === 1 ? "seat" : "seats";

      if (tierNameEl) {
        tierNameEl.textContent = tierLabel;
      }
      if (perSeatEl) {
        perSeatEl.textContent = formatCurrency(perSeat);
      }
      if (totalLineEl) {
        if (count === 0) {
          totalLineEl.textContent = "Select one or more modules on the left to calculate team pricing.";
        } else if (currentInterval === "annual") {
          totalLineEl.textContent = `${formatCurrency(monthlyTotal)} / month for ${seats} ${seatWord} (${formatCurrency(annualTotal)} billed annually)`;
        } else {
          totalLineEl.textContent = `${formatCurrency(monthlyTotal)} / month for ${seats} ${seatWord} (billed monthly)`;
        }
      }
      if (selectedListEl) {
        selectedListEl.textContent = count > 0 ? selected.map((item) => item.name).join(" + ") : "None selected";
      }
      if (subtotalEl) {
        subtotalEl.textContent = `${formatCurrency(subtotalPerSeat)} / seat / mo`;
      }
      if (savingsEl) {
        if (savingsPerSeat > 0) {
          const totalSavingsMonthly = savingsPerSeat * seats;
          savingsEl.textContent = `${formatCurrency(savingsPerSeat)} / seat / mo (${formatCurrency(totalSavingsMonthly)}/mo team savings)`;
        } else {
          savingsEl.textContent = "$0 / seat / mo";
        }
      }

      const preReleaseModules = selected.filter((item) => item.status !== "live");
      if (statusNoteEl) {
        if (preReleaseModules.length > 0) {
          const details = preReleaseModules
            .map((item) => `${item.name} (${item.statusLabel})`)
            .join(", ");
          statusNoteEl.textContent = `Includes pre-release module availability: ${details}. Reserve early access when creating your workspace.`;
          statusNoteEl.hidden = false;
        } else {
          statusNoteEl.textContent = "";
          statusNoteEl.hidden = true;
        }
      }

      const isEnterpriseSize = seats >= enterpriseThreshold;
      if (enterpriseNoteEl) {
        enterpriseNoteEl.hidden = !isEnterpriseSize;
      }

      if (ctaEl instanceof HTMLAnchorElement) {
        if (isEnterpriseSize) {
          const moduleNames = count > 0 ? selected.map((item) => item.name).join(", ") : "Enterprise Platform";
          const subject = encodeURIComponent(`DollhouseMCP Enterprise Quote (${seats} seats)`);
          const body = encodeURIComponent(
            `Hello DollhouseMCP team,\n\nWe are interested in enterprise pricing for ${seats} seats (${currentInterval} billing) covering: ${moduleNames}.\n`
          );
          ctaEl.href = `mailto:${salesEmail}?subject=${subject}&body=${body}`;
          ctaEl.textContent = `Contact enterprise sales (${seats}+ seats)`;
        } else if (count === 0) {
          ctaEl.href = buildSignupUrl(signupBase, { plan: "pro", interval: currentInterval });
          ctaEl.textContent = "Start free 30-day Pro trial";
        } else {
          const intent = preReleaseModules.length > 0 ? "early-access" : "";
          ctaEl.href = buildSignupUrl(signupBase, {
            plan: planKey,
            interval: currentInterval,
            seats,
            intent,
          });
          ctaEl.textContent =
            preReleaseModules.length > 0
              ? `Request early access (${seats} ${seatWord})`
              : `Continue with ${count === 3 ? threeName : "selected plan"}`;
        }
      }

      if (microcopyEl) {
        microcopyEl.textContent = isEnterpriseSize
          ? "Dedicated deployment, SAML SSO, SCIM, and volume discounts included in enterprise quotes."
          : "Need an individual workspace first? Start a 30-day free Pro trial with no credit card required.";
      }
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
          updatePricingDisplays();
          updateCalculator();
        });
      });
    }

    if (calculatorRoot) {
      const checkboxes = calculatorRoot.querySelectorAll("[data-calc-module]");
      const seatInput = calculatorRoot.querySelector("[data-calc-seats]");
      const presetButtons = calculatorRoot.querySelectorAll("[data-seat-preset]");

      checkboxes.forEach((checkbox) => {
        checkbox.addEventListener("change", updateCalculator);
      });

      seatInput?.addEventListener("input", updateCalculator);
      seatInput?.addEventListener("change", () => {
        const val = Number.parseInt(seatInput.value, 10);
        if (!Number.isFinite(val) || val < 1) {
          seatInput.value = "1";
        } else if (val > 500) {
          seatInput.value = "500";
        }
        updateCalculator();
      });

      presetButtons.forEach((button) => {
        button.addEventListener("click", () => {
          const preset = button.dataset.seatPreset;
          if (seatInput && preset) {
            seatInput.value = preset;
            updateCalculator();
          }
        });
      });
    }

    updatePricingDisplays();
    updateCalculator();
  };

  initNavDropdowns();
  initDeploymentChooser();
  initPricingAndCalculator();
})();
