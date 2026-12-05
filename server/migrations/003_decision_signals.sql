-- Per-signal evidence scores and the weights version behind each decision (PLAN §4), for calibration.
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS signals jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS weights text;
