(() => {
  "use strict";
  const form = document.querySelector("[data-pricing-waitlist]");
  if (!form) return;
  const { product, email } = form.elements;
  const button = form.querySelector('button[type="submit"]');
  const status = form.querySelector("[data-waitlist-status]");
  let pending = false;

  document.querySelectorAll("[data-waitlist-key]").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || pending) return;
      const key = link.dataset.waitlistKey;
      if (!Array.from(product.options).some((option) => option.value === key)) return;
      product.value = key;
      status.textContent = "";
      // Keep the real fragment URL so opening a new tab and no-script both work.
      setTimeout(() => email.focus({ preventScroll: true }), 0);
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending) return;
    const data = new URLSearchParams(new FormData(form));
    pending = true;
    button.disabled = true;
    product.disabled = true;
    email.readOnly = true;
    status.textContent = "Joining the waitlist…";
    try {
      const response = await fetch(form.action, {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        body: data,
        signal: AbortSignal.timeout(10000),
      });
      const result = await response.json();
      if (!response.ok || result.joined !== true) {
        status.textContent = response.status === 429
          ? "Too many requests. Please try again later."
          : "We couldn’t save your request. Please try again.";
        return;
      }
      status.textContent = "You’re on the waitlist.";
      email.value = "";
    } catch {
      status.textContent = "We couldn’t confirm your request. It’s safe to try again.";
    } finally {
      email.readOnly = false;
      product.disabled = false;
      button.disabled = false;
      pending = false;
      status.focus();
    }
  });
})();
