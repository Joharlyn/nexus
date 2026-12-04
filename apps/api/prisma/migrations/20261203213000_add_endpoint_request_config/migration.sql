-- Optional static request defaults; existing endpoints remain unchanged.
ALTER TABLE "ApiEndpoint" ADD COLUMN "requestConfig" JSONB;
