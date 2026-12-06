export function enableCopy(button: HTMLButtonElement, value: string, status: Element) {
  button.hidden = !navigator.clipboard?.writeText;
  if (button.hidden) return;
  const label = button.textContent;
  let reset: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener("click", async () => {
    clearTimeout(reset);
    // Clear first so that a repeated copy is announced again.
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = "Copied";
      setTimeout(() => { status.textContent = " Address copied."; }, 100);
      // The button label and the confirmation clear together.
      reset = setTimeout(() => { button.textContent = label; status.textContent = ""; }, 2500);
    } catch {
      setTimeout(() => { status.textContent = " Select and copy the address."; }, 100);
    }
  });
}
