(() => {
  const player = document.getElementById("hero-video");
  const options = document.getElementById("hero-video-options");
  const heading = document.getElementById("hero-video-heading");
  if (!(player instanceof HTMLVideoElement) || !options || !heading) return;

  const buttons = Array.from(options.querySelectorAll("button[data-video-url][data-poster-url]"));
  let activeIndex = buttons.findIndex((button) => button.getAttribute("aria-pressed") === "true");
  if (activeIndex < 0) return;

  function selectEpisode(index, keepPlaying) {
    if (index === activeIndex) return;

    const button = buttons[index];
    player.pause();
    buttons[activeIndex].setAttribute("aria-pressed", "false");
    button.setAttribute("aria-pressed", "true");
    activeIndex = index;
    heading.textContent = `${index + 1} / ${buttons.length} · ${button.textContent.trim()}`;

    player.src = button.dataset.videoUrl;
    player.poster = button.dataset.posterUrl;
    player.load();

    if (keepPlaying) {
      player.play().catch(() => {
        // If playback is interrupted or blocked, the native play control remains available.
      });
    }
  }

  buttons.forEach((button, index) => {
    button.addEventListener("click", () => selectEpisode(index, !player.paused));
  });
  player.addEventListener("ended", () => selectEpisode((activeIndex + 1) % buttons.length, true));

  options.hidden = false;
})();
