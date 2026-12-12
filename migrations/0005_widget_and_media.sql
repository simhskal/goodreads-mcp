ALTER TABLE goodreads_books
  ADD COLUMN IF NOT EXISTS cover_url TEXT,
  ADD COLUMN IF NOT EXISTS goodreads_url TEXT,
  ADD COLUMN IF NOT EXISTS pages INTEGER,
  ADD COLUMN IF NOT EXISTS year_published INTEGER;

CREATE TABLE IF NOT EXISTS widget_configs (
  widget_id TEXT PRIMARY KEY,
  auth_user_id TEXT NOT NULL REFERENCES goodreads_profiles(auth_user_id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  allowed_shelves TEXT[] NOT NULL DEFAULT '{}',
  show_ratings BOOLEAN NOT NULL DEFAULT TRUE,
  show_reviews BOOLEAN NOT NULL DEFAULT FALSE,
  show_stats BOOLEAN NOT NULL DEFAULT TRUE,
  default_theme TEXT NOT NULL DEFAULT 'editorial',
  default_layout TEXT NOT NULL DEFAULT 'shelf',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS widget_configs_user ON widget_configs(auth_user_id);
