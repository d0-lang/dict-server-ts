-- The dictionary file format: one SQLite file per language pair
-- (data/<pair>.sqlite). Kept by hand instead of migrations, because the files
-- are write-once build artifacts and the tables are WITHOUT ROWID: the
-- composite primary key *is* the table. `forms` has one more index, by entry
-- for the forms with grammar (a noun's nominative plural, `братья`); a
-- language without case on its forms has no rows in it.
-- Files are rebuilt, not migrated; `PRAGMA user_version` holds the schema
-- version (format.json). See README.md.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE entries (
  id         INTEGER PRIMARY KEY,
  lemma      TEXT NOT NULL,
  pos        TEXT NOT NULL,
  source_pos TEXT NOT NULL,
  etymology  INTEGER NOT NULL,
  case_class INTEGER NOT NULL,
  features   TEXT,
  pages      TEXT,
  frequency  INTEGER,
  form_count INTEGER,
  principal_parts TEXT
);

CREATE TABLE senses (
  entry_id INTEGER NOT NULL,
  idx      INTEGER NOT NULL,
  glosses  TEXT NOT NULL,
  see      TEXT,
  examples TEXT,
  also_pos TEXT,
  takes    TEXT,
  form_gloss TEXT,
  PRIMARY KEY (entry_id, idx)
) WITHOUT ROWID;

CREATE TABLE pronunciations (
  entry_id INTEGER NOT NULL,
  idx      INTEGER NOT NULL,
  kind     TEXT NOT NULL CHECK (kind IN ('ipa', 'audio', 'reading')),
  value    TEXT NOT NULL,
  PRIMARY KEY (entry_id, idx)
) WITHOUT ROWID;

CREATE TABLE forms (
  form     TEXT NOT NULL,
  entry_id INTEGER NOT NULL,
  source   INTEGER NOT NULL,
  grammar  TEXT,
  marks    TEXT,
  PRIMARY KEY (form, entry_id)
) WITHOUT ROWID;
CREATE INDEX forms_with_grammar ON forms (entry_id) WHERE grammar IS NOT NULL;

CREATE TABLE form_pronunciations (
  form     TEXT NOT NULL,
  entry_id INTEGER NOT NULL,
  marks    TEXT NOT NULL,
  ipa      TEXT,
  audio    TEXT,
  PRIMARY KEY (form, entry_id, marks)
) WITHOUT ROWID;

CREATE TABLE archaic_forms (
  form     TEXT NOT NULL,
  entry_id INTEGER NOT NULL,
  grammar  TEXT,
  PRIMARY KEY (form, entry_id)
) WITHOUT ROWID;

CREATE TABLE modifiers (
  form     TEXT NOT NULL,
  word     TEXT NOT NULL,
  entry_id INTEGER NOT NULL,
  PRIMARY KEY (form, word, entry_id)
) WITHOUT ROWID;

CREATE TABLE old_senses (
  entry_id INTEGER NOT NULL,
  idx      INTEGER NOT NULL,
  glosses  TEXT NOT NULL,
  PRIMARY KEY (entry_id, idx)
) WITHOUT ROWID;
