// Shifts the hero's paper layers with the pointer, nearer layers further.
const art = document.getElementById("art");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

if (art && !still) {
  let frame = 0;
  art.addEventListener("pointermove", (event) => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const box = art.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width - 0.5) * 2;
      const y = ((event.clientY - box.top) / box.height - 0.5) * 2;
      art.style.setProperty("--mx", x.toFixed(3));
      art.style.setProperty("--my", y.toFixed(3));
    });
  });
  art.addEventListener("pointerleave", () => {
    art.style.setProperty("--mx", "0");
    art.style.setProperty("--my", "0");
  });
}
