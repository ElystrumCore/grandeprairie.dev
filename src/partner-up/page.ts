import { enableCopy } from "./clipboard";
import { renderFoundationContent } from "./content";
import { startHeroSlideshow } from "./hero";

renderFoundationContent();
startHeroSlideshow();

// The email draft works in the downloadable preview as well as on Pages.
const topics = document.querySelector<HTMLFieldSetElement>("#topics");
const subscribe = document.querySelector<HTMLAnchorElement>("#subscribe-link");
const hint = document.querySelector<HTMLElement>("#subscribe-hint");

if (topics && subscribe && hint) {
  const recipient = subscribe.href.split("?")[0];
  const updateDraft = () => {
    const selected = Array.from(topics.querySelectorAll<HTMLInputElement>("input:checked"), input => input.value);
    // The link always stays a real, focusable link; with no topics it opens a plain request.
    if (selected.length === 0) {
      subscribe.href = `${recipient}?subject=Subscription%20request`;
      hint.textContent = "No topics chosen. Opens a plain subscription email for you to review and send.";
      return;
    }

    const body = `Hello Partner Up Foundation,\n\nPlease send me email updates about: ${selected.join(", ")}.\n\nThank you!`;
    subscribe.href = `${recipient}?subject=Subscription%20request&body=${encodeURIComponent(body)}`;
    hint.textContent = "Opens an email draft for you to review and send.";
  };

  topics.hidden = false;
  updateDraft();
  topics.addEventListener("change", updateDraft);
  window.addEventListener("pageshow", updateDraft);
}

const copyButton = document.querySelector<HTMLButtonElement>(".subscribe .copy-email");
const address = document.querySelector("#updates-address")?.textContent;
const feedback = document.querySelector("#copy-feedback");
if (copyButton && address && feedback) enableCopy(copyButton, address, feedback);

const transferCopy = document.querySelector<HTMLButtonElement>(".giving-contact .copy-email");
const transferAddress = document.querySelector("#etransfer-address")?.textContent;
const transferFeedback = document.querySelector("#etransfer-feedback");
if (transferCopy && transferAddress && transferFeedback) enableCopy(transferCopy, transferAddress, transferFeedback);

// Keep in step with the menu breakpoint in site.css (@media (max-width: 700px)).
const MENU_QUERY = "(max-width: 700px)";
const header = document.querySelector<HTMLElement>(".site-header");
const menu = document.querySelector<HTMLDialogElement>("#mobile-nav");
const toggle = document.querySelector<HTMLButtonElement>(".menu-toggle");
const close = menu?.querySelector<HTMLButtonElement>(".menu-close");
if (menu && toggle && close && header) {
  const mobile = matchMedia(MENU_QUERY);
  // The sheet starts where the header is, so the concept banner above stays whole and dimmed.
  // When that would leave too little room (short screens, high zoom), it covers the whole screen.
  const placeSheet = () => {
    const top = Math.max(0, Math.round(header.getBoundingClientRect().top));
    menu.style.setProperty("--sheet-top", (innerHeight - top < 400 ? 0 : top) + "px");
  };
  const focusables = () => Array.from(menu.querySelectorAll<HTMLElement>("a[href], button"));
  let chosen: HTMLAnchorElement | null = null;

  toggle.addEventListener("click", () => {
    placeSheet();
    menu.showModal();
    toggle.setAttribute("aria-expanded", "true");
    close.focus();
    // Hiding the page scrollbar can re-wrap the banner and move the header.
    requestAnimationFrame(placeSheet);
  });
  const onResize = () => { if (menu.open) placeSheet(); };
  addEventListener("resize", onResize);
  addEventListener("orientationchange", onResize);
  menu.addEventListener("close", () => {
    toggle.setAttribute("aria-expanded", "false");
    menu.style.removeProperty("--sheet-top");
    const target = chosen?.hash ? document.querySelector<HTMLElement>(chosen.hash) : null;
    if (target) {
      // A chosen destination keeps keyboard focus where the page landed.
      const heading = target === document.body ? document.querySelector<HTMLElement>("h1") : target.querySelector<HTMLElement>("h1, h2");
      const focusTarget = heading ?? target;
      if (!focusTarget.hasAttribute("tabindex")) focusTarget.setAttribute("tabindex", "-1");
      focusTarget.focus({ preventScroll: true });
    } else if (!chosen && mobile.matches) {
      toggle.focus({ preventScroll: true });
    }
    chosen = null;
  });
  close.addEventListener("click", () => menu.close());
  menu.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a");
    if (link) {
      chosen = link;
      menu.close();
    } else if (event.target === menu) {
      const box = menu.getBoundingClientRect();
      if (event.clientY < box.top || event.clientY >= box.bottom) menu.close();
    }
  });
  menu.addEventListener("keydown", event => {
    if (event.key !== "Tab") return;
    const items = focusables();
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });
  mobile.addEventListener("change", () => {
    if (!mobile.matches && menu.open) menu.close();
  });
}

const sentinel = document.querySelector(".header-sentinel");
const footer = document.querySelector("footer");
if (header && sentinel && footer && "IntersectionObserver" in window) {
  const sections = Array.from(document.querySelectorAll<HTMLElement>(
    ".hero, #donate, #community, #supporters, #sponsor, #get-involved, #about, #service-dogs, #faq, #updates"
  ));
  const links = document.querySelectorAll<HTMLAnchorElement>(".desktop-nav a, #mobile-nav .sheet-nav a");
  let observers: IntersectionObserver[] = [];

  const observe = () => {
    observers.forEach(observer => observer.disconnect());
    const headerHeight = header.offsetHeight;
    const line = Math.round(headerHeight + (innerHeight - headerHeight) * .35);
    const update = () => {
      const current = sections.findLast(section => section.getBoundingClientRect().top <= line);
      const id = footer.getBoundingClientRect().bottom <= innerHeight + 1 ? "updates" : current?.id;
      // Sections without their own desktop link highlight the nearest one.
      const alias: Record<string, string> = { "get-involved": "donate", sponsor: "supporters", "service-dogs": "about", faq: "about" };
      for (const link of links) {
        const inDesktop = link.closest(".desktop-nav") !== null;
        const target = inDesktop && id && alias[id] ? alias[id] : id;
        if (target && link.hash === "#" + target) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    };
    const seam = new IntersectionObserver(() => {
      header.dataset.scrolled = String(sentinel.getBoundingClientRect().top < headerHeight);
    }, { rootMargin: `-${headerHeight}px 0px 0px 0px`, threshold: [0, 1] });
    const spy = new IntersectionObserver(update, {
      rootMargin: `-${line}px 0px -${Math.max(0, innerHeight - line - 1)}px 0px`
    });
    const end = new IntersectionObserver(update, { threshold: [0, 1] });
    seam.observe(sentinel);
    sections.forEach(section => spy.observe(section));
    end.observe(footer);
    observers = [seam, spy, end];
    update();
  };
  window.addEventListener("resize", observe);
  observe();
}

// Printing: CSS cannot open a closed <details>, so open them all for print (FAQ answers, the
// ways to support and the review notes inside them) and restore them afterwards.
let closedForPrint: HTMLDetailsElement[] = [];
addEventListener("beforeprint", () => {
  // Added to, not replaced: a second beforeprint must not forget the ones opened by the first.
  const closed = Array.from(document.querySelectorAll<HTMLDetailsElement>("details:not([open])"));
  closedForPrint.push(...closed);
  // Exclusive accordions (details[name]) close each other, so drop the name while printing.
  for (const details of closed) {
    details.dataset.printName = details.name;
    details.removeAttribute("name");
    details.open = true;
  }
});
addEventListener("afterprint", () => {
  for (const details of closedForPrint) {
    details.open = false;
    if (details.dataset.printName) details.name = details.dataset.printName;
    delete details.dataset.printName;
  }
  closedForPrint = [];
});
