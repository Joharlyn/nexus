/*
  Warnings:

  - A unique constraint covering the columns `[id,workspaceId]` on the table `Api` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "CredentialKind" AS ENUM ('apiKey', 'bearerToken', 'basicAuth');

-- CreateTable
CREATE TABLE "Credential" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CredentialKind" NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "apiId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "encryptedSecret" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Credential_workspaceId_apiId_idx" ON "Credential"("workspaceId", "apiId");

-- CreateIndex
CREATE UNIQUE INDEX "Api_id_workspaceId_key" ON "Api"("id", "workspaceId");

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_apiId_workspaceId_fkey" FOREIGN KEY ("apiId", "workspaceId") REFERENCES "Api"("id", "workspaceId") ON DELETE CASCADE ON UPDATE RESTRICT;
