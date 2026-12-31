-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('pending_verification', 'active');

-- CreateEnum
CREATE TYPE "email_token_type" AS ENUM ('email_verification', 'password_reset');

-- CreateEnum
CREATE TYPE "membership_role" AS ENUM ('owner', 'member');

-- CreateEnum
CREATE TYPE "membership_status" AS ENUM ('pending', 'active', 'rejected', 'expired');

-- CreateEnum
CREATE TYPE "invitation_status" AS ENUM ('pending', 'accepted', 'rejected', 'expired');

-- CreateEnum
CREATE TYPE "split_type" AS ENUM ('equal', 'manual');

-- CreateEnum
CREATE TYPE "expense_status" AS ENUM ('pending_approval', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "vote_decision" AS ENUM ('approved', 'rejected');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT,
    "email" TEXT NOT NULL,
    "email_verified_at" TIMESTAMPTZ,
    "password_hash" TEXT NOT NULL,
    "status" "user_status" NOT NULL DEFAULT 'pending_verification',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "type" "email_token_type" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qattahs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "currency" CHAR(3) NOT NULL DEFAULT 'EGP',
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qattahs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "qattah_id" UUID NOT NULL,
    "user_id" UUID,
    "email" TEXT NOT NULL,
    "role" "membership_role" NOT NULL,
    "status" "membership_status" NOT NULL,
    "invited_by" UUID,
    "joined_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "membership_id" UUID NOT NULL,
    "qattah_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "invited_by" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" "invitation_status" NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ NOT NULL,
    "responded_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "qattah_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "paid_by_membership_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount_piasters" INTEGER NOT NULL,
    "expense_date" DATE NOT NULL,
    "split_type" "split_type" NOT NULL,
    "status" "expense_status" NOT NULL DEFAULT 'pending_approval',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_shares" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "expense_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "amount_piasters" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_votes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "expense_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "expense_version" INTEGER NOT NULL,
    "decision" "vote_decision" NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_votes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "email_tokens_token_hash_key" ON "email_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "email_tokens_user_id_type_idx" ON "email_tokens"("user_id", "type");

-- CreateIndex
CREATE INDEX "email_tokens_expires_at_idx" ON "email_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "qattahs_owner_id_idx" ON "qattahs"("owner_id");

-- CreateIndex
CREATE INDEX "memberships_qattah_id_status_idx" ON "memberships"("qattah_id", "status");

-- CreateIndex
CREATE INDEX "memberships_user_id_idx" ON "memberships"("user_id");

-- CreateIndex
CREATE INDEX "memberships_email_idx" ON "memberships"("email");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_qattah_email_open_uidx" ON "memberships"("qattah_id", "email") WHERE (status IN ('pending', 'active'));

-- CreateIndex
CREATE UNIQUE INDEX "memberships_qattah_owner_uidx" ON "memberships"("qattah_id") WHERE (role = 'owner');

-- CreateIndex
CREATE UNIQUE INDEX "invitations_membership_id_key" ON "invitations"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_email_status_idx" ON "invitations"("email", "status");

-- CreateIndex
CREATE INDEX "invitations_qattah_id_status_idx" ON "invitations"("qattah_id", "status");

-- CreateIndex
CREATE INDEX "invitations_expires_at_idx" ON "invitations"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_qattah_email_pending_uidx" ON "invitations"("qattah_id", "email") WHERE (status = 'pending');

-- CreateIndex
CREATE INDEX "expenses_qattah_id_status_idx" ON "expenses"("qattah_id", "status");

-- CreateIndex
CREATE INDEX "expenses_qattah_id_expense_date_idx" ON "expenses"("qattah_id", "expense_date" DESC);

-- CreateIndex
CREATE INDEX "expenses_paid_by_membership_id_idx" ON "expenses"("paid_by_membership_id");

-- CreateIndex
CREATE INDEX "expenses_created_by_idx" ON "expenses"("created_by");

-- CreateIndex
CREATE INDEX "expense_shares_membership_id_idx" ON "expense_shares"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_shares_expense_id_membership_id_key" ON "expense_shares"("expense_id", "membership_id");

-- CreateIndex
CREATE INDEX "expense_votes_expense_id_expense_version_idx" ON "expense_votes"("expense_id", "expense_version");

-- CreateIndex
CREATE INDEX "expense_votes_membership_id_idx" ON "expense_votes"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_votes_expense_id_membership_id_expense_version_key" ON "expense_votes"("expense_id", "membership_id", "expense_version");

-- AddForeignKey
ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qattahs" ADD CONSTRAINT "qattahs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_qattah_id_fkey" FOREIGN KEY ("qattah_id") REFERENCES "qattahs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_qattah_id_fkey" FOREIGN KEY ("qattah_id") REFERENCES "qattahs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_qattah_id_fkey" FOREIGN KEY ("qattah_id") REFERENCES "qattahs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_membership_id_fkey" FOREIGN KEY ("paid_by_membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_shares" ADD CONSTRAINT "expense_shares_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_shares" ADD CONSTRAINT "expense_shares_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_votes" ADD CONSTRAINT "expense_votes_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_votes" ADD CONSTRAINT "expense_votes_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK constraints cannot be declared in the Prisma schema.
-- They are added here as raw SQL, matching engineering/database.md.
ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase_chk" CHECK (email = lower(email));
ALTER TABLE "users" ADD CONSTRAINT "users_email_length_chk" CHECK (char_length(email) >= 3);
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_email_lowercase_chk" CHECK (email = lower(email));
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_email_lowercase_chk" CHECK (email = lower(email));
ALTER TABLE "qattahs" ADD CONSTRAINT "qattahs_name_length_chk" CHECK (char_length(name) BETWEEN 2 AND 80);
ALTER TABLE "qattahs" ADD CONSTRAINT "qattahs_currency_egp_chk" CHECK (currency = 'EGP');
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_piasters_positive_chk" CHECK (amount_piasters > 0);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_description_length_chk" CHECK (char_length(description) BETWEEN 1 AND 200);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_version_chk" CHECK (version >= 1);
ALTER TABLE "expense_shares" ADD CONSTRAINT "expense_shares_amount_piasters_chk" CHECK (amount_piasters >= 0);
ALTER TABLE "expense_votes" ADD CONSTRAINT "expense_votes_expense_version_chk" CHECK (expense_version >= 1);
