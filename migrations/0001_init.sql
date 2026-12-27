-- Small server values: the signing key and the owner's settings (JSON).
CREATE TABLE kv (
	k TEXT PRIMARY KEY,
	v TEXT NOT NULL
);

CREATE TABLE pages (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	tags TEXT NOT NULL DEFAULT '[]',
	pinned INTEGER NOT NULL DEFAULT 0,
	latest INTEGER NOT NULL,
	created_at INTEGER NOT NULL,          -- every timestamp is unix ms
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER                    -- trash; purged after 30 days
);
CREATE INDEX pages_order ON pages (deleted_at, pinned DESC, updated_at DESC);

-- files is JSON [{name, size, type, sha256, key}]. key is the R2 object, unique
-- per upload and never derived from the version number, so a failed publish can
-- never touch another version's files. Restores reuse the same keys.
CREATE TABLE versions (
	page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
	n INTEGER NOT NULL,
	entry TEXT NOT NULL,
	files TEXT NOT NULL,
	hash TEXT NOT NULL,                   -- sha256 over entry + sorted (name, sha256)
	message TEXT NOT NULL DEFAULT '',
	markdown TEXT NOT NULL DEFAULT '',    -- entry file as Markdown, for agents and comparing
	markdown_truncated INTEGER NOT NULL DEFAULT 0,
	agent TEXT NOT NULL DEFAULT '',       -- connection name, or 'You'
	connection_id TEXT,
	chat_title TEXT NOT NULL DEFAULT '',
	chat_url TEXT NOT NULL DEFAULT '',
	restored_from INTEGER,
	warnings TEXT NOT NULL DEFAULT '[]',  -- JSON PageWarning[]
	created_at INTEGER NOT NULL,
	PRIMARY KEY (page_id, n)
);

-- One row per page, holding the latest version's text. Written in the same batch as the publish.
CREATE VIRTUAL TABLE page_search USING fts5(
	page_id UNINDEXED, title, tags, body,
	tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3'
);

CREATE TABLE comments (
	id TEXT PRIMARY KEY,
	page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
	parent_id TEXT REFERENCES comments (id) ON DELETE CASCADE,
	version INTEGER NOT NULL,
	quote TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL,
	author TEXT NOT NULL,                 -- 'You' or the connection name
	from_agent INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	resolved_at INTEGER,
	resolved_by TEXT NOT NULL DEFAULT '',
	resolved_version INTEGER
);
CREATE INDEX comments_page ON comments (page_id, created_at);

CREATE TABLE shares (
	id TEXT PRIMARY KEY,
	page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
	version INTEGER NOT NULL,
	name TEXT NOT NULL DEFAULT '',
	google INTEGER NOT NULL,
	expires_at INTEGER,                   -- null: never
	off_at INTEGER,
	password_hash TEXT NOT NULL DEFAULT '',
	alert INTEGER NOT NULL DEFAULT 1,
	views INTEGER NOT NULL DEFAULT 0,
	visitors INTEGER NOT NULL DEFAULT 0,
	last_viewed_at INTEGER,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX shares_page ON shares (page_id);

-- Keyed hashes of visitors, never raw addresses.
CREATE TABLE share_visitors (
	share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
	visitor TEXT NOT NULL,
	last_at INTEGER NOT NULL,
	PRIMARY KEY (share_id, visitor)
);

-- One-time upload links. The secret is stored hashed.
CREATE TABLE uploads (
	hash TEXT PRIMARY KEY,
	page_id TEXT,                         -- null: creates a page
	base_version INTEGER,
	meta TEXT NOT NULL,                   -- JSON UploadMeta
	connection_id TEXT NOT NULL,
	expires_at INTEGER NOT NULL,
	claimed_at INTEGER,
	content_hash TEXT,
	result TEXT                           -- JSON PublishResult, replayed to retries of the same content
);

-- Apps connected over MCP. Permissions are read on every call, so changes apply at once.
CREATE TABLE connections (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	client_id TEXT NOT NULL,
	grant_id TEXT,
	can_publish INTEGER NOT NULL DEFAULT 1,
	can_share INTEGER NOT NULL DEFAULT 1,
	can_delete INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	last_used_at INTEGER,
	revoked_at INTEGER
);

CREATE TABLE activity (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL,                   -- 'share.opened'
	page_id TEXT NOT NULL,
	share_id TEXT,
	detail TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL,
	seen_at INTEGER
);
CREATE INDEX activity_unseen ON activity (seen_at, created_at DESC);

CREATE TABLE passkeys (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	x TEXT NOT NULL,
	y TEXT NOT NULL,
	sign_count INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);

-- Deleting a passkey ends the sessions it opened. passkey_id is null for setup sessions.
CREATE TABLE sessions (
	hash TEXT PRIMARY KEY,
	passkey_id TEXT REFERENCES passkeys (id) ON DELETE CASCADE,
	expires_at INTEGER NOT NULL
);

CREATE TABLE challenges (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	value TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE TABLE failures (
	key TEXT PRIMARY KEY,
	count INTEGER NOT NULL,
	first_at INTEGER NOT NULL,
	locked_until INTEGER NOT NULL DEFAULT 0
);
