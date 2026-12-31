import { escapeHtml } from "./html.js";
import { widgetSnippets } from "./snippets.js";
import type { WidgetConfig } from "./types.js";
import { sharesYear } from "./widget-shelves.js";

export interface WidgetManageInput {
  widgets: WidgetConfig[];
  baseUrl: string;
  goodreadsUserId?: string;
  saved?: boolean;
}

export function widgetManageContent(input: WidgetManageInput): string {
  const { baseUrl, widgets } = input;
  const heading = `<h1>Your widget</h1>
  <p>A widget shares the shelves you choose. Disable or rotate it at any time;
  your RSS key is never part of a widget.</p>
  ${input.saved ? '<p class="ok">Saved.</p>' : ""}`;

  if (!input.goodreadsUserId) {
    return `${heading}
    <div class="card">
      <p>Connect your Goodreads profile first.</p>
      <a class="button" href="/">Back to setup</a>
    </div>`;
  }

  if (!widgets.length) {
    return `${heading}
    <div class="card">
      <h2>Create a widget</h2>
      <p>This publishes the shelves you allow. Reviews stay hidden unless you
      turn them on.</p>
      <form method="post" action="/widget">
        <input type="hidden" name="action" value="create" />
        <label>Shared shelves
          <input name="shelves" placeholder="read, currently-reading, to-read" />
        </label>
        <p class="note">Leave empty to share read, currently-reading, to-read, and favorites. Slugs are comma-separated.</p>
        <label class="check"><input type="checkbox" name="stats" checked /> Show reading totals</label>
        <label class="check"><input type="checkbox" name="reviews" /> Show my reviews</label>
        <button type="submit">Create widget</button>
      </form>
    </div>`;
  }

  const cards = widgets
    .map((widget) => {
      const snippets = widgetSnippets({
        baseUrl,
        widgetId: widget.widgetId,
        shelf: widget.allowedShelves[0] ?? "currently-reading",
        layout: widget.defaultLayout,
        theme: widget.defaultTheme,
        showStats: widget.showStats,
        sharesYear: sharesYear(widget),
      });
      const formId = `update-${widget.widgetId}`;
      return `<div class="widget-card">
        <header>
          <h3>${escapeHtml(widget.widgetId)}</h3>
          <span class="status ${widget.enabled ? "on" : ""}">${
            widget.enabled ? "live" : "disabled"
          }</span>
        </header>

        <form id="${formId}" method="post" action="/widget">
          <input type="hidden" name="action" value="update" />
          <input type="hidden" name="widgetId" value="${escapeHtml(widget.widgetId)}" />
          <label>Shared shelves
            <input name="shelves" value="${escapeHtml(widget.allowedShelves.join(", "))}" placeholder="read, currently-reading" />
          </label>
          <div class="row">
            <label>Theme
              <select name="theme">
                ${options(["editorial", "dark", "minimal", "spines"], widget.defaultTheme)}
              </select>
            </label>
            <label>Layout
              <select name="layout">
                ${options(["shelf", "grid", "strip", "currently-reading"], widget.defaultLayout)}
              </select>
            </label>
          </div>
          <label class="check"><input type="checkbox" name="stats" ${
            widget.showStats ? "checked" : ""
          } /> Show reading totals</label>
          <label class="check"><input type="checkbox" name="reviews" ${
            widget.showReviews ? "checked" : ""
          } /> Show my reviews</label>
        </form>

        <div class="actions">
          <button type="submit" form="${formId}">Save</button>
          <form method="post" action="/widget">
            <input type="hidden" name="action" value="toggle" />
            <input type="hidden" name="widgetId" value="${escapeHtml(widget.widgetId)}" />
            <input type="hidden" name="enabled" value="${widget.enabled ? "0" : "1"}" />
            <button class="secondary" type="submit">${widget.enabled ? "Disable" : "Enable"}</button>
          </form>
          <form method="post" action="/widget">
            <input type="hidden" name="action" value="rotate" />
            <input type="hidden" name="widgetId" value="${escapeHtml(widget.widgetId)}" />
            <button class="secondary" type="submit">Rotate id</button>
          </form>
          <form method="post" action="/widget">
            <input type="hidden" name="action" value="delete" />
            <input type="hidden" name="widgetId" value="${escapeHtml(widget.widgetId)}" />
            <button class="danger" type="submit">Delete</button>
          </form>
        </div>

        <pre>${escapeHtml(snippets.html)}</pre>
        ${stackedLink(widget, snippets.stackedUrl)}
        <p class="note"><a href="${escapeHtml(
          snippets.studioUrl,
        )}">Open in the studio</a> · <a href="/">Back to the site</a></p>
      </div>`;
    })
    .join("");

  return `${heading}
  <div class="card">
    <h2>${widgets.length === 1 ? "Your widget" : "Your widgets"}</h2>
    <p class="note">Everything updates as soon as you save. Disabling takes
    effect on the next request.</p>
    ${cards}
  </div>
  <div class="card">
    <h2>Create another</h2>
    <form method="post" action="/widget">
      <input type="hidden" name="action" value="create" />
      <label>Shared shelves
        <input name="shelves" placeholder="read, currently-reading" />
      </label>
      <label class="check"><input type="checkbox" name="stats" checked /> Show reading totals</label>
      <label class="check"><input type="checkbox" name="reviews" /> Show my reviews</label>
      <button type="submit">Create widget</button>
    </form>
  </div>`;
}

function stackedLink(widget: WidgetConfig, url: string | undefined): string {
  if (!widget.enabled) return "";
  return url
    ? `<p><a href="${escapeHtml(url)}">See your year as a stack of books</a>. Anyone with the link can.</p>`
    : `<p class="note">To get your year as a stack of books, share the read shelf and show reading totals.</p>`;
}

function options(values: string[], selected: string): string {
  return values
    .map(
      (value) =>
        `<option value="${value}"${value === selected ? " selected" : ""}>${value}</option>`,
    )
    .join("");
}
