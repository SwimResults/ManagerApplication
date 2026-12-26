import { Component, inject, ChangeDetectionStrategy } from "@angular/core";
import {
    MAT_DIALOG_DATA,
    MatDialogRef,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose
} from "@angular/material/dialog";
import {MatFormField, MatLabel} from "@angular/material/select";
import {MatInput} from "@angular/material/input";
import {ReactiveFormsModule, FormsModule} from "@angular/forms";
import {MatButton} from "@angular/material/button";
import {ImportFileRequest} from '@swimresults/angular';

@Component({
    selector: 'sr-admin-import-text-dialog',
    templateUrl: './import-text-dialog.component.html',
    styleUrls: ['./import-text-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatDialogTitle, MatDialogContent, MatFormField, MatLabel, MatInput, ReactiveFormsModule, FormsModule, MatDialogActions, MatButton, MatDialogClose]
})
export class ImportTextDialogComponent {
    dialogRef = inject<MatDialogRef<ImportTextDialogComponent>>(MatDialogRef);
    data = inject<ImportFileRequest>(MAT_DIALOG_DATA);


    onNoClick(): void {
        this.dialogRef.close();
    }
}
