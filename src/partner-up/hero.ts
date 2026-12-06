// Hero background slideshow (option D). The headline and buttons never move; only the photo
// behind them and its caption change. Two rounds, then it rests on the first photo.
const INTERVAL_MS = 7000;

export function startHeroSlideshow(): void {
  const show = document.querySelector<HTMLElement>("[data-show]");
  const caption = show?.querySelector<HTMLElement>(".show-caption");
  const toggle = show?.querySelector<HTMLButtonElement>(".show-toggle");
  if (!show || !caption || !toggle) return;
  const slides = Array.from(show.querySelectorAll<HTMLElement>(".slide"));
  const dots = Array.from(show.querySelectorAll<HTMLButtonElement>(".show-dot"));
  if (slides.length < 2 || dots.length !== slides.length) return;

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const maxAdvances = slides.length * 2 - 1;
  let current = 0;
  let advances = 0;
  let timer = 0;
  let paused = false;
  let held = false; // mouse over the hero, or keyboard focus inside it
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
    if (still || paused || held || offscreen) return;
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
    schedule();
  };

  dots.forEach((dot, i) => dot.addEventListener("click", () => { go(i); setPaused(true); }));
  toggle.addEventListener("click", () => {
    if (paused && advances >= maxAdvances) advances = 0;
    setPaused(!paused);
  });

  // Reduced motion: the first photo stays; the dots still switch photos, without animation.
  if (still) return;

  const hold = (value: boolean) => { held = value; schedule(); };
  show.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") hold(true); });
  show.addEventListener("pointerleave", () => hold(false));
  show.addEventListener("focusin", () => hold(true));
  show.addEventListener("focusout", event => {
    if (!(event.relatedTarget instanceof Node && show.contains(event.relatedTarget))) hold(false);
  });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      offscreen = !(entries[0]?.isIntersecting ?? true);
      schedule();
    }).observe(show);
  }

  toggle.hidden = false;
  show.classList.add("is-live");
  schedule();
}
