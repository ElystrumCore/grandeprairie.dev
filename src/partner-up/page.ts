import { enableCopy } from "./clipboard";
import { renderFoundationContent } from "./content";

renderFoundationContent();

// The email draft works in the downloadable preview as well as on Pages.
const topics = document.querySelector<HTMLFieldSetElement>("#topics");
const subscribe = document.querySelector<HTMLAnchorElement>("#subscribe-link");
const hint = document.querySelector<HTMLElement>("#subscribe-hint");

if (topics && subscribe && hint) {
  const recipient = subscribe.href.split("?")[0];
  const updateDraft = () => {
    const selected = Array.from(topics.querySelectorAll<HTMLInputElement>("input:checked"), input => input.value);
    if (selected.length === 0) {
      subscribe.removeAttribute("href");
      subscribe.setAttribute("aria-disabled", "true");
      hint.textContent = "Choose at least one topic to prepare your email.";
      return;
    }

    const body = `Hello Partner Up Foundation,\n\nPlease send me email updates about: ${selected.join(", ")}.\n\nThank you!`;
    subscribe.href = `${recipient}?subject=Subscription%20request&body=${encodeURIComponent(body)}`;
    subscribe.removeAttribute("aria-disabled");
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

const menu = document.querySelector<HTMLDialogElement>("#mobile-nav");
const toggle = document.querySelector<HTMLButtonElement>(".menu-toggle");
if (menu && toggle) {
  const mobile = matchMedia("(max-width: 520px)");
  const links = Array.from(menu.querySelectorAll<HTMLAnchorElement>("a"));
  const close = menu.querySelector<HTMLButtonElement>(".menu-close")!;
  toggle.addEventListener("click", () => {
    menu.showModal();
    toggle.setAttribute("aria-expanded", "true");
    links[0]?.focus();
  });
  menu.addEventListener("close", () => {
    toggle.setAttribute("aria-expanded", "false");
    if (mobile.matches) toggle.focus({ preventScroll: true });
  });
  close.addEventListener("click", () => menu.close());
  menu.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("a")) menu.close();
    else if (event.target === menu) {
      const box = menu.getBoundingClientRect();
      if (event.clientY < box.top || event.clientY >= box.bottom) menu.close();
    }
  });
  menu.addEventListener("keydown", event => {
    if (event.key !== "Tab") return;
    if (event.shiftKey && document.activeElement === links[0]) {
      event.preventDefault();
      close.focus();
    } else if (!event.shiftKey && document.activeElement === close) {
      event.preventDefault();
      links[0]?.focus();
    }
  });
  mobile.addEventListener("change", () => {
    if (!mobile.matches && menu.open) menu.close();
  });
}

const header = document.querySelector<HTMLElement>(".site-header");
const sentinel = document.querySelector(".header-sentinel");
const footer = document.querySelector("footer");
if (header && sentinel && footer && "IntersectionObserver" in window) {
  const sections = Array.from(document.querySelectorAll<HTMLElement>(
    ".hero, #donate, #community, #supporters, #sponsor, #get-involved, #about, #service-dogs, #faq, #updates"
  ));
  const links = document.querySelectorAll<HTMLAnchorElement>(".desktop-nav a, #mobile-nav a[href^='#']");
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
