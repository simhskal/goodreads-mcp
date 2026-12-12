# @organized-chaos/goodreads-widget

An embeddable bookshelf for a Goodreads library. One script tag, no framework,
no runtime dependencies, no Goodreads password.

## Script tag

```html
<script
  type="module"
  src="https://goodreads-mcp-chi.vercel.app/sdk/v1/goodreads-shelf.js"
></script>

<goodreads-shelf
  widget="w_..."
  shelf="currently-reading"
  layout="shelf"
  theme="editorial"
  limit="6"
></goodreads-shelf>
```

Goodreads serves shelf feeds only with the owner's private RSS key, so shelves
load through a widget id. Connect once at
[goodreads-mcp-chi.vercel.app/connect](https://goodreads-mcp-chi.vercel.app/connect)
and turn on the website widget to get one. The key stays encrypted on the
server and never reaches the page. To preview a layout before connecting, point
`demo` at a JSON file with a `books` array.

## React

```sh
pnpm add @organized-chaos/goodreads-widget
```

```tsx
import { GoodreadsShelf } from "@organized-chaos/goodreads-widget/react";

export function Reading() {
  return <GoodreadsShelf widget="w_..." shelf="read" layout="grid" showStats />;
}
```

## Typed client

```ts
import { fetchBookshelf } from "@organized-chaos/goodreads-widget/client";

const shelf = await fetchBookshelf({
  widget: "w_...",
  shelf: "read",
  limit: 20,
});
```

## Attributes

| Attribute    | Values                                        | Default             |
| ------------ | --------------------------------------------- | ------------------- |
| `widget`     | Widget id from the connect flow               | —                   |
| `demo`       | URL of a JSON file with a `books` array       | —                   |
| `shelf`      | Any shelf slug                                | `currently-reading` |
| `limit`      | 1–100                                         | `12`                |
| `layout`     | `shelf`, `grid`, `strip`, `currently-reading` | `shelf`             |
| `theme`      | `editorial`, `dark`, `minimal`, `spines`      | `editorial`         |
| `show-stats` | Present to show reading totals                | off                 |
| `hide-badge` | Present to remove the Goodreads MCP link      | off                 |
| `base-url`   | Hosted origin, for self-hosting               | hosted deployment   |

Covers fall back from the stored Goodreads cover to Open Library by ISBN, then to
a typographic spine, so a shelf never shows a broken image. The element uses
Shadow DOM, so host page styles do not leak in.
