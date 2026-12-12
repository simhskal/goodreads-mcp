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
  user="12345678"
  shelf="currently-reading"
  layout="shelf"
  theme="editorial"
  limit="6"
></goodreads-shelf>
```

A public shelf needs only the numeric Goodreads user id. Private shelves, full
CSV history, and reading stats need a widget id from the hosted connect flow:

```html
<goodreads-shelf
  widget="w_..."
  shelf="read"
  layout="grid"
  show-stats
></goodreads-shelf>
```

## React

```sh
pnpm add @organized-chaos/goodreads-widget
```

```tsx
import { GoodreadsShelf } from "@organized-chaos/goodreads-widget/react";

export function Reading() {
  return (
    <GoodreadsShelf user="12345678" shelf="read" layout="grid" showStats />
  );
}
```

## Typed client

```ts
import { fetchBookshelf } from "@organized-chaos/goodreads-widget/client";

const shelf = await fetchBookshelf({
  user: "12345678",
  shelf: "read",
  limit: 20,
});
```

## Attributes

| Attribute    | Values                                        | Default             |
| ------------ | --------------------------------------------- | ------------------- |
| `user`       | Numeric Goodreads user id                     | —                   |
| `widget`     | Widget id from the connect flow               | —                   |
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
