import {Component, Input, OnInit, inject, ChangeDetectionStrategy} from '@angular/core';
import {FormBuilder, FormsModule, ReactiveFormsModule} from "@angular/forms";
import {MatDialog} from "@angular/material/dialog";
import {ImportTextDialogComponent} from "./import-text-dialog.component";
import {MatIcon} from '@angular/material/icon';
import {MatRadioButton, MatRadioGroup} from '@angular/material/radio';
import {TranslatePipe} from '@ngx-translate/core';
import {GroupBoxComponent} from '../../../../layout/group-box/group-box.component';
import {MatCheckbox, MatCheckboxChange} from '@angular/material/checkbox';
import {SpinnerComponent} from '../../../../layout/element/spinner/spinner.component';
import {EventService, FileService, MeetingEvent, ImportFileRequest, ImportFileService, MeetingImpl} from '@swimresults/angular';
import {firstValueFrom} from 'rxjs';
import {ImportPreview, ImportPreviewService} from '../../../../core/service/import-preview.service';
import {ImportReportComponent} from '../import-report/import-report.component';
import {previewErrorKey} from '../import-report/import-report.functions';

interface FileList {
    name: string,
    url: string,
    event: MeetingEvent,
    exists: boolean
}

@Component({
    selector: 'sr-import-tool',
    templateUrl: './import-tool.component.html',
    styleUrls: ['./import-tool.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatIcon, ReactiveFormsModule, MatRadioGroup, MatRadioButton, TranslatePipe, GroupBoxComponent, FormsModule, MatCheckbox, SpinnerComponent, ImportReportComponent]
})
export class ImportToolComponent implements OnInit {
    private eventService = inject(EventService);
    private fileService = inject(FileService);
    private importService = inject(ImportFileService);
    private previewService = inject(ImportPreviewService);
    private fb = inject(FormBuilder);
    private dialog = inject(MatDialog);

    @Input() meeting: MeetingImpl = {} as MeetingImpl;

    fileTypeList = [
        {name: 'DSV', value: "dsv"},
        {name: 'LEF', value: "lef"},
        {name: 'PDF', value: "pdf"},
        {name: 'TXT', value: "pdf_txt"},
    ];

    importFeatures: Map<string, boolean> = new Map([
        ["event", true],
        ["age_group", false],
        ["heat", true],
        ["start", true],
        ["result", true],
        ["disqualification", true]
    ]);


    importFeatureNames: Map<string, string> = new Map([
        ["event", "Wettkämpfe"],
        ["age_group", "Wertungsgruppen"],
        ["heat", "Läufe"],
        ["start", "Starts"],
        ["result", "Ergebnisse"],
        ["disqualification", "Disqualifikationen"]
    ]);


    currentFileType: string = ""
    currentFile?: FileList;

    events: MeetingEvent[] = [];
    files: FileList[] = [];

    importUrl: string = "";
    importFileType: string = "";
    importListType: string = "";
    importExclude: string = "";
    importInclude: string = "";
    selectedFile: File | null = null;

    runningImport: boolean = false;
    checking: boolean = false;
    /** The checked file with everything needed to import it. */
    report?: {preview: ImportPreview, request: ImportFileRequest, file: File | null, name: string};
    reportError: string = "";
    runningCertificationToggle: boolean = false;

    ngOnInit() {
        this.fetchEvents();
    }

    fetchEvents() {
        if (this.meeting.meet_id) {
            this.eventService.getEventsByMeeting(this.meeting.meet_id).subscribe(data => {
                this.events = data ?? []; // the server sends null for a meeting without events
                this.updateFileList()
            })
        }
    }

    updateFileList() {
        if (!this.meeting) return;
        this.files = [];
        for (const event of this.events) {
            const file = {
                url: this.fileService.getUrlFromMask(this.meeting.data.ftp_result_list_mask ?? '', event.number ?? 0),
                name: "WK " + event.number,
                event: event,
                exists: false
            }
            //this.fileService.checkExistence(file.url).then(exists => file.exists = exists);
            this.files.push(file);
        }
    }

    onFileTypeChange(v: string) {
        this.currentFileType = v;
    }

    onSelectFile(file: FileList) {
        this.currentFile = file;
    }


    /** Shows what the import would change, without importing. */
    async onCheck() {
        this.report = undefined;
        this.reportError = '';
        this.checking = true;
        this.fetchEvents(); // the names for the report
        try {
            const request = await this.prepareRequest();
            if (!request) return;
            const file = this.selectedFile;
            const preview = await firstValueFrom(this.previewService.preview(request, file));
            this.report = {preview, request, file, name: file?.name ?? request.url};
        } catch (error) {
            console.error(error);
            this.reportError = previewErrorKey((error as {status?: number}).status ?? 0);
        } finally {
            this.checking = false;
        }
    }

    /** Imports the checked file, even if something else has been chosen above since then. */
    onImportChecked(events: number[] | null) {
        if (!this.report) return;
        const {request, file} = this.report;
        this.report = undefined;
        this.sendImport(events ? {...request, include_events: events, exclude_events: []} : request, file);
    }

    async onImport() {
        this.report = undefined;
        this.reportError = '';
        this.runningImport = true;
        try {
            const request = await this.prepareRequest();
            if (request) await this.sendImport(request, this.selectedFile);
        } catch (error) {
            console.error(error);
        } finally {
            this.runningImport = false;
        }
    }

    private async sendImport(request: ImportFileRequest, file: File | null) {
        this.runningImport = true;
        try {
            // Close previous stream and create a fresh one; it has to be open before the import starts
            this.importService.closeStream();
            await this.importService.openStream(this.importService.generateStreamId());
            await firstValueFrom(this.importService.importFile(request, file), {defaultValue: undefined});
        } catch (error) {
            console.error('import failed', error);
        } finally {
            this.runningImport = false;
        }
    }

    /** The request for the current input, null without a meeting or if the text dialog was cancelled. */
    private async prepareRequest(): Promise<ImportFileRequest | null> {
        if (!this.meeting.meet_id) return null;
        const request: ImportFileRequest = {
            url: this.importUrl,
            text: "",
            file_extension: this.importFileType.toUpperCase(),
            file_type: this.importListType.toUpperCase(),
            exclude_events: this.eventNumbers(this.importExclude),
            include_events: this.eventNumbers(this.importInclude),
            meeting: this.meeting.meet_id,
            features: [...this.importFeatures].filter(([, on]) => on).map(([feature]) => feature)
        };
        if (this.importFileType !== 'pdf_txt') return request;

        const withText = await firstValueFrom(this.importService.readToPdfBeforeImport(request));
        const dialog = this.dialog.open(ImportTextDialogComponent, {data: withText, width: '80%'});
        return await firstValueFrom(dialog.afterClosed(), {defaultValue: null}) || null;
    }

    private eventNumbers(input: string): number[] {
        return input ? input.split(",").map(Number) : [];
    }

    setCurrentFileForImport() {
        if (this.currentFile) {
            this.onFileTypeChange("pdf");

            this.importUrl = this.currentFile.url;
            this.importFileType = "pdf";
            this.importListType = "result_list";
            this.importExclude = "";
            this.importInclude = this.currentFile.event.number + ",";
        }
    }

    openCurrentFile() {
        if (this.currentFile && this.currentFile.url) {
            window.open(this.currentFile.url, "_blank")
        }
    }

    toggleCurrentFileEventCertification() {
        if (this.currentFile && this.meeting.meet_id) {
            this.runningCertificationToggle = true;
            this.eventService.updateEventCertification(this.meeting.meet_id, this.currentFile?.event.number ?? 0).subscribe({
                next: (_ => {
                    this.runningCertificationToggle = false;
                    this.fetchEvents();
                }),
                error: (_ => {
                    this.runningCertificationToggle = false;
                })
            });
        }
    }

    featureChanged(feature: string, $event: MatCheckboxChange) {
        this.importFeatures.set(feature, $event.checked)
    }

    onFileSelect(event: Event) {
        const input = event.target as HTMLInputElement;
        if (input.files && input.files.length > 0) {
            this.selectedFile = input.files[0];
            this.importUrl = ""; // Clear URL when file is selected

            // Infer file type from extension if not already set
            const fileName = this.selectedFile.name.toLowerCase();
            if (fileName.endsWith('.lef') || fileName.endsWith('.lxf')) {
                this.importFileType = 'lef';
                this.currentFileType = 'lef';
            } else if (fileName.endsWith('.dsv') || fileName.endsWith('.dsv6') || fileName.endsWith('.dsv7')) {
                this.importFileType = 'dsv';
                this.currentFileType = 'dsv';
            } else if (fileName.endsWith('.pdf')) {
                this.importFileType = 'pdf';
                this.currentFileType = 'pdf';
            }
        }
    }

    clearFile() {
        this.selectedFile = null;
        // Reset the file input
        const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
        if (fileInput) {
            fileInput.value = '';
        }
    }

    onUrlChange() {
        if (this.importUrl) {
            this.clearFile(); // Clear file when URL is entered
        }
    }
}

