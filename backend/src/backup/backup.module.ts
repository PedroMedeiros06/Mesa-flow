import { Module } from "@nestjs/common";
import { StorageClient } from "../storage/storage.client.js";
import { BackupService } from "./backup.service.js";

@Module({
  providers: [BackupService, StorageClient],
  exports: [BackupService],
})
export class BackupModule {}
