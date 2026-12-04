export function enableCopy(button: HTMLButtonElement, value: string, status: Element) {
  button.hidden = !navigator.clipboard?.writeText;
  if (button.hidden) return;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = "Copied";
      status.textContent = " Address copied.";
    } catch {
      status.textContent = " Select and copy the address.";
    }
  });
}
