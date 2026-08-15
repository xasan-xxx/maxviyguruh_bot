-- DropIndex
DROP INDEX "Account_ownerTgId_key";

-- CreateTable
CREATE TABLE "OwnerPermission" (
    "telegramId" BIGINT NOT NULL,
    "maxAccounts" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OwnerPermission_pkey" PRIMARY KEY ("telegramId")
);

-- CreateIndex
CREATE INDEX "Account_ownerTgId_idx" ON "Account"("ownerTgId");

