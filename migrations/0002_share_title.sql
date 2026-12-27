-- A link shows the title from when it was made or moved, so private renames stay private.
ALTER TABLE shares ADD COLUMN title TEXT NOT NULL DEFAULT '';
UPDATE shares SET title = (SELECT title FROM pages WHERE id = shares.page_id);
