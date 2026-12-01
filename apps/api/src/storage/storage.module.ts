import { Global, Module } from '@nestjs/common';
import { PhotoRetentionService } from './photo-retention.service';
import { R2StorageService } from './r2-storage.service';

@Global()
@Module({
  providers: [R2StorageService, PhotoRetentionService],
  exports: [R2StorageService, PhotoRetentionService],
})
export class StorageModule {}
