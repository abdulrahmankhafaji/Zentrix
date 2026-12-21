-- Sessions that exist only to let a member enrol in required two-factor auth.
ALTER TABLE "Session" ADD COLUMN "enrolmentOnly" BOOLEAN NOT NULL DEFAULT false;
