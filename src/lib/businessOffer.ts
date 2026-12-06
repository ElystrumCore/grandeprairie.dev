export const NOTE_LIMIT = 1500;

export const offerStarters: Record<string, { label: string; note: string }[]> = {
  "1": [
    {
      "label": "Build a prototype",
      "note": "I can help prototype the mobile work order. Could we start with a blank copy of the paper form and test one order with the phone offline?"
    },
    {
      "label": "Field-test the design",
      "note": "I can help test a work order in field conditions. Which phone and gloves should we use for the first trial?"
    },
    {
      "label": "Map the workflow",
      "note": "I can help map how a work order gets from the technician to the office. Could we walk through one completed order together?"
    }
  ],
  "2": [
    {
      "label": "Design the mobile menu",
      "note": "I can turn your current menu into a page that reads well on a phone. Could you share the menu you use at the counter so I can mock up one section?"
    },
    {
      "label": "Set up staff editing",
      "note": "I can build a simple way for staff to update menu items and opening hours. Could we try changing one item and setting holiday hours together?"
    },
    {
      "label": "Test the customer experience",
      "note": "I can test the site on phones. Could we start by checking how quickly a customer can find a drink on the menu and see when you open?"
    }
  ],
  "3": [
    {
      "label": "Review sample imagery",
      "note": "I can review sample images to see what is visible on your bins. Do you have photos taken when the fill level was known?"
    },
    {
      "label": "Test estimate accuracy",
      "note": "I can compare trial estimates with recorded bin levels. What readings could we use as a reference, and how much error would matter to your crew?"
    },
    {
      "label": "Map the crew’s bin checks",
      "note": "I can help map how the crew checks bins today. Which decisions depend on a level reading, and when would an uncertain estimate need a follow-up check?"
    }
  ]
};

export const draftKey = (id: string) => `gp:business-offer:${id}`;

export function readHandoff(hash: string) {
  const params = new URLSearchParams(hash.slice(1));
  const note = params.get("offer-note");
  return { focus: hash === "#offer" || note !== null, note: note?.slice(0, NOTE_LIMIT) ?? null };
}

export function readDraft(id: string) {
  try { return (sessionStorage.getItem(draftKey(id)) ?? "").slice(0, NOTE_LIMIT); }
  catch { return ""; }
}

export function saveDraft(id: string, note: string) {
  try {
    if (note) sessionStorage.setItem(draftKey(id), note.slice(0, NOTE_LIMIT));
    else sessionStorage.removeItem(draftKey(id));
    return true;
  } catch { return false; }
}
