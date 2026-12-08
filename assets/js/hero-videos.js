(() => {
  const player = document.getElementById("hero-video");
  const options = document.getElementById("hero-video-options");
  const description = document.getElementById("hero-video-description");
  const duration = document.getElementById("hero-video-duration");
  const buttons = options.querySelectorAll("button");
  let activeButton = options.querySelector('[aria-pressed="true"]');

  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (button === activeButton) return;

      activeButton.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      activeButton = button;

      player.src = button.dataset.videoUrl;
      player.poster = button.dataset.posterUrl;
      player.setAttribute("aria-label", button.dataset.title);

      description.textContent = button.dataset.description;
      duration.textContent = button.dataset.duration;
    });
  }

  options.hidden = false;
})();
