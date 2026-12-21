-- Two-factor authentication (TOTP) state on the user.
ALTER TABLE "User" ADD COLUMN "twoFactorSecret" TEXT;
ALTER TABLE "User" ADD COLUMN "twoFactorRecoveryCodes" TEXT;
ALTER TABLE "User" ADD COLUMN "twoFactorConfirmedAt" TIMESTAMP(3);
