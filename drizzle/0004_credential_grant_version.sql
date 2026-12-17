-- Existing grants have no known issuance version and remain invalid.
ALTER TABLE "auth_tokens" ADD COLUMN "version" integer;
