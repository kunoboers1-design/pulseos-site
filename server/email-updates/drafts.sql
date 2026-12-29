-- MARK: - Een reservering per campagne
-- Comment NL: Bewaar uitsluitend de unieke sleutel, de aanmaaktijd en het Brevo-campagnenummer.
CREATE TABLE IF NOT EXISTS email_drafts (
  campaign_key TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  brevo_id INTEGER
);
