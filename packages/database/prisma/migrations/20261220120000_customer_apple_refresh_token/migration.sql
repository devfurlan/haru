-- Refresh token da Apple pra revogar na exclusão de conta (idempotente).
ALTER TABLE "CustomerAccount" ADD COLUMN IF NOT EXISTS "appleRefreshToken" TEXT;
ALTER TABLE "CustomerAccount" ADD COLUMN IF NOT EXISTS "appleClientId" TEXT;
