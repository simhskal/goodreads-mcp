// Owner-only links (GitHub, Status) stay hidden for visitors.
// Turn them on in this browser with ?owner=1, off with ?owner=0.
// This only hides links; the URLs themselves are public.
try {
  const flag = new URLSearchParams(location.search).get("owner");
  if (flag === "1") localStorage.setItem("owner", "1");
  if (flag === "0") localStorage.removeItem("owner");
  if (localStorage.getItem("owner") === "1")
    document.documentElement.classList.add("is-owner");
} catch {
  // Storage blocked: links stay hidden.
}
