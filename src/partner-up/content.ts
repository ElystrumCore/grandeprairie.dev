// Only publish foundation-approved material here. Obtain consent for names, quotes and photos.
import { enableCopy } from "./clipboard";
import approvedContent from "../../partner-up/approved-content.json";

interface Photo { src: string; alt: string }
interface TeamStory {
  title: string;
  name: string;
  quote: string;
  task: string;
  photo: Photo; // Also used as the clip’s poster.
  video?: { src: string; captions: string }; // Approved clip and English WebVTT track.
}
interface Person { name: string; role: string; photo?: Photo }
interface FoundationEvent {
  title: string;
  startsAt: string; // ISO 8601 with an offset
  endsAt: string;
  venue: string;
  rsvp: string;
  calendar?: string; // Optional official calendar URL
  photo?: Photo;
}
interface FoundationContent {
  story?: TeamStory; // Replaces the static Bomber and Joanne section.
  storyPhoto?: Photo; // Adds a photo to the static Bomber and Joanne section instead.
  people?: Person[];
  sherlockBones?: { photo: Photo; caption: string; postUrl?: string };
  societyRegistration?: string;
  founded?: string;
  allocation?: string;
  event?: FoundationEvent;
  interac?: { autodepositEmail: string; recipientName: string; message: string };
  cheque?: { payee: string; mailingAddress: string };
  signupUrl?: string; // Foundation-owned subscription form
  bottleDrive?: { instructions: string; detailsUrl: string };
  // Sponsors are listed statically in #supporters (the Paw sponsor wall), so there is no slot here.
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(label: string, url: string, className = "textlink") {
  const a = element("a", label, className);
  a.href = url;
  return a;
}

function picture(photo: Photo) {
  const img = element("img");
  img.src = photo.src;
  img.alt = photo.alt;
  img.loading = "lazy";
  return img;
}

function renderStory(story: TeamStory) {
  const section = element("section", undefined, "wrap about profile-story section-space");
  const copy = element("div");
  copy.append(element("h2", story.title), element("p", story.task), element("blockquote", story.quote), element("p", story.name));
  section.append(copy);
  if (story.video?.src && story.video.captions) {
    const player = element("video");
    player.controls = true;
    player.playsInline = true;
    player.preload = "none";
    player.poster = story.photo.src;
    player.src = story.video.src;
    player.setAttribute("aria-label", story.title);
    const captions = element("track");
    captions.kind = "captions";
    captions.label = "English";
    captions.srclang = "en";
    captions.src = story.video.captions;
    captions.default = true;
    player.append(captions, link("Open the story video", story.video.src));
    section.append(player);
  } else {
    section.append(picture(story.photo));
  }
  // The approved story takes the place of the static one, so the page never shows two.
  document.querySelector("#team-story")?.replaceChildren(section);
}

function renderTrust(content: FoundationContent) {
  const { people, societyRegistration, founded, allocation } = content;
  if (!people?.length && !societyRegistration && !founded && !allocation) return;
  const section = element("section", undefined, "wrap section-space");
  section.append(element("h2", "Who we are"));
  if (founded) section.append(element("p", "Founded in " + founded));
  if (societyRegistration) section.append(element("p", "Alberta society registration " + societyRegistration));
  if (allocation) section.append(element("h3", "Where your money goes"), element("p", allocation));
  if (people?.length) {
    const list = element("ul", undefined, "people");
    for (const person of people) {
      const item = element("li");
      if (person.photo) item.append(picture(person.photo));
      item.append(element("strong", person.name), element("div", person.role));
      list.append(item);
    }
    section.append(list);
  }
  document.querySelector("#who-we-are")?.append(section);
}

function calendarData(event: FoundationEvent, start: Date, end: Date) {
  const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const escapeText = (text: string) => text.replaceAll("\\", "\\\\").replaceAll(/\r\n|\r|\n/g, "\\n").replaceAll(/[,;]/g, "\\$&");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Partner Up Foundation//Community Events//EN",
    "BEGIN:VEVENT", "UID:" + stamp(start) + "@partner-up.grandeprairie.dev", "DTSTAMP:" + stamp(new Date()),
    "DTSTART:" + stamp(start), "DTEND:" + stamp(end), "SUMMARY:" + escapeText(event.title),
    "LOCATION:" + escapeText(event.venue), "DESCRIPTION:" + escapeText(event.rsvp), "END:VEVENT", "END:VCALENDAR"];
  // Calendar lines fold at 75 octets, including the continuation space.
  const encoder = new TextEncoder();
  const folded = lines.map(line => {
    let result = "", length = 0;
    for (const char of line) {
      const size = encoder.encode(char).length;
      if (length + size > 75) { result += "\r\n "; length = 1; }
      result += char;
      length += size;
    }
    return result;
  });
  return "data:text/calendar;charset=utf-8," + encodeURIComponent(folded.join("\r\n") + "\r\n");
}

function renderEvent(event: FoundationEvent) {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  if (!(end > start) || end.valueOf() <= Date.now()) return;
  const card = element("article", undefined, "event-card");
  const date = element("time", new Intl.DateTimeFormat("en-CA", {
    dateStyle: "full", timeStyle: "short", timeZone: "America/Edmonton"
  }).format(start) + " (Grande Prairie time)");
  date.dateTime = event.startsAt;
  card.append(element("p", "Upcoming event", "date"), element("h3", event.title), date, element("p", event.venue));
  if (event.photo) {
    const image = picture(event.photo);
    image.className = "event-photo";
    card.append(image);
  }
  const actions = element("div", undefined, "actions");
  const calendar = link("Add to calendar (.ics)", event.calendar ?? calendarData(event, start, end));
  if (!event.calendar) calendar.download = "partner-up-event.ics";
  actions.append(link("Event details and RSVP", event.rsvp), calendar);
  const share = link("Share by email", "mailto:?subject=" + encodeURIComponent(event.title) + "&body=" + encodeURIComponent(event.rsvp));
  actions.append(share);
  card.append(actions);
  document.querySelector("#upcoming-event")?.append(card);
}

function renderDirectGiving({ interac, cheque }: FoundationContent) {
  const container = document.querySelector("#direct-giving");
  if (!container || (!interac && !cheque)) return;
  if (interac) {
    const address = element("strong", interac.autodepositEmail);
    container.append(element("h3", "Interac e-Transfer"), element("p", "Autodeposit recipient: " + interac.recipientName), address);
    const copy = element("button", "Copy address", "copy-email");
    const status = element("span");
    status.setAttribute("role", "status");
    copy.type = "button";
    enableCopy(copy, interac.autodepositEmail, status);
    container.append(copy, status);
    container.append(element("p", interac.message));
  }
  if (cheque) {
    container.append(element("h3", "Give by cheque"), element("p", "Make your cheque payable to " + cheque.payee + "."),
      element("address", cheque.mailingAddress));
  }
}

export function renderFoundationContent(content: FoundationContent = approvedContent) {
  if (content.story) renderStory(content.story);
  else if (content.storyPhoto) {
    document.querySelector("#team-story .profile-story > div:first-child")?.append(picture(content.storyPhoto));
  }
  if (content.event) renderEvent(content.event);
  if (content.sherlockBones) {
    const story = content.sherlockBones;
    const figure = element("figure");
    const photo = picture(story.photo);
    photo.className = "event-photo";
    figure.append(photo, element("figcaption", story.caption));
    const article = document.querySelector("#sherlock-bones");
    article?.append(figure);
    if (story.postUrl) article?.append(link("See our event post", story.postUrl));
  }
  renderTrust(content);
  renderDirectGiving(content);
  if (content.bottleDrive) {
    const details = element("details");
    details.name = "support";
    const body = element("div");
    body.append(element("p", content.bottleDrive.instructions), link("Bottle drop-off details", content.bottleDrive.detailsUrl));
    details.id = "bottles";
    details.append(element("summary", "Donate bottles year round"), body);
    const existing = document.querySelector("#bottles");
    if (existing) existing.replaceWith(details);
    else document.querySelector(".support-choices")?.append(details);
  }
  if (content.signupUrl) {
    document.querySelector(".subscribe")?.replaceChildren(link("Sign up for email updates", content.signupUrl, "button primary"));
  }
}
