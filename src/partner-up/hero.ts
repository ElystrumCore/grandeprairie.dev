// Hero background slideshow (option D). The headline and buttons never move; only the photo
// behind them and its caption change. Two rounds, then it rests on the first photo.
const INTERVAL_MS = 7000;

export function startHeroSlideshow(): void {
  const show = document.querySelector<HTMLElement>("[data-show]");
  const caption = show?.querySelector<HTMLElement>(".show-caption");
  const toggle = show?.querySelector<HTMLButtonElement>(".show-toggle");
  const controls = show?.querySelector<HTMLElement>(".show-controls");
  if (!show || !caption || !toggle || !controls) return;
  const slides = Array.from(show.querySelectorAll<HTMLElement>(".slide"));
  const dots = Array.from(show.querySelectorAll<HTMLButtonElement>(".show-dot"));
  if (slides.length < 2 || dots.length !== slides.length) return;

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Two full rounds end back on the first photo, the one that matches the mission headline.
  const maxAdvances = slides.length * 2;
  let current = 0;
  let advances = 0;
  let timer = 0;
  let paused = false;
  // Hover and focus hold separately, so one ending cannot release the other.
  let hovered = false;
  let focusedInside = false;
  let offscreen = false;

  const go = (n: number) => {
    slides[current]?.classList.remove("is-current");
    dots[current]?.removeAttribute("aria-current");
    current = (n + slides.length) % slides.length;
    slides[current]?.classList.add("is-current");
    dots[current]?.setAttribute("aria-current", "true");
    caption.textContent = slides[current]?.dataset.caption ?? "";
  };

  const schedule = () => {
    window.clearTimeout(timer);
    if (still || paused || hovered || focusedInside || offscreen) return;
    timer = window.setTimeout(() => {
      advances += 1;
      go(current + 1);
      if (advances >= maxAdvances) setPaused(true);
      else schedule();
    }, INTERVAL_MS);
  };

  const setPaused = (value: boolean) => {
    paused = value;
    show.classList.toggle("is-paused", value);
    toggle.dataset.state = value ? "paused" : "playing";
    toggle.setAttribute("aria-label", value ? "Play slideshow" : "Pause slideshow");
    // WAI-ARIA carousel pattern: captions are announced only when the photos are not rotating.
    if (!still) caption.setAttribute("aria-live", value ? "polite" : "off");
    schedule();
  };

  // Pause first, so the caption of the chosen photo is announced.
  dots.forEach((dot, i) => dot.addEventListener("click", () => { setPaused(true); go(i); }));
  toggle.addEventListener("click", () => {
    if (paused && advances >= maxAdvances) advances = 0;
    // The toggle sits inside the slideshow, so a mouse pressing Play is also hovering it.
    // An explicit Play overrides that hover hold; the next pointerleave/enter restores it.
    if (paused) hovered = false;
    setPaused(!paused);
  });

  // Reduced motion: the first photo stays; the dots still switch photos, without animation.
  if (still) return;

  show.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") { hovered = true; schedule(); }
  });
  show.addEventListener("pointerleave", () => { hovered = false; schedule(); });
  // Focus on the slideshow's own controls (a tapped or keyboard-pressed Play) is not a hold;
  // only focus on the headline's links and buttons holds the current photo.
  show.addEventListener("focusin", event => {
    focusedInside = !(event.target instanceof Node && controls.contains(event.target));
    schedule();
  });
  show.addEventListener("focusout", event => {
    if (!(event.relatedTarget instanceof Node && show.contains(event.relatedTarget))) {
      focusedInside = false;
      schedule();
    }
  });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      offscreen = !(entries[0]?.isIntersecting ?? true);
      schedule();
    }).observe(show);
  }

  toggle.hidden = false;
  show.classList.add("is-live");
  caption.setAttribute("aria-live", "off");
  schedule();
}
