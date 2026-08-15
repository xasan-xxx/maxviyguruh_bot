-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "ownerTgId" BIGINT NOT NULL,
    "login" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "groupId" BIGINT,
    "groupTitle" TEXT,
    "cardNumber" TEXT,
    "priceDaily" INTEGER,
    "priceWeekly" INTEGER,
    "priceMonthly" INTEGER,
    "priceYearly" INTEGER,
    "platformExpiry" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "memberTgId" BIGINT NOT NULL,
    "memberUsername" TEXT,
    "tariff" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "receiptFileId" TEXT,
    "reminderSent" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "telegramId" BIGINT NOT NULL,
    "accountId" TEXT,
    "state" TEXT,
    "tempData" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("telegramId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_login_key" ON "Account"("login" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "Account_ownerTgId_key" ON "Account"("ownerTgId" ASC);

-- CreateIndex
CREATE INDEX "Member_accountId_idx" ON "Member"("accountId" ASC);

-- CreateIndex
CREATE INDEX "Member_memberTgId_idx" ON "Member"("memberTgId" ASC);

-- CreateIndex
CREATE INDEX "Member_status_expiresAt_idx" ON "Member"("status" ASC, "expiresAt" ASC);

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

