import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../shared/shared.module';
import { PdfReaderComponent } from './pdf-reader/pdf-reader.component';

/**
 * The in-browser PDF reader, lazy-loaded (with pdf.js) only when a book is opened:
 * /books/:id/read (public books) and /online/books/:id/read (online library).
 */
@NgModule({
  declarations: [PdfReaderComponent],
  imports: [CommonModule, FormsModule, SharedModule, RouterModule.forChild([{ path: '', component: PdfReaderComponent }])]
})
export class ReaderModule {}
