import { Global, Module } from '@nestjs/common';
import { DocumentScannerService } from './services/document-scanner.service';
import { SequenceService } from './services/sequence.service';

@Global()
@Module({
  providers: [SequenceService, DocumentScannerService],
  exports: [SequenceService, DocumentScannerService],
})
export class CommonModule {}
