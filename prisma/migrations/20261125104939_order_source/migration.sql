-- CreateEnum
CREATE TYPE "order_source" AS ENUM ('STAFF', 'WEB');

-- AlterEnum
ALTER TYPE "user_role" ADD VALUE 'WEB_CHANNEL';

-- AlterTable
ALTER TABLE "rental_orders" ADD COLUMN     "source" "order_source" NOT NULL DEFAULT 'STAFF';
