import { Component, ChangeDetectionStrategy } from '@angular/core';
import {AutoImportToolComponent} from "../auto-import-tool/auto-import-tool.component";
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
  selector: 'app-auto-import-view',
    imports: [
        AutoImportToolComponent,
        GroupBoxComponent,
        MatIcon,
        TranslatePipe
    ],
  templateUrl: './auto-import-view.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './auto-import-view.component.scss'
})
export class AutoImportViewComponent {
    autoImporters: number[] = [1];

    // Marker colours to tell importers apart (left stripe); mid-tones that work in light and dark mode
    private readonly colorPalette = [
        '#7c5cd6', '#3b82f6', '#d4a017', '#2f9e44', '#e8590c',
        '#d6336c', '#0c8599', '#e03131', '#1c7ed6', '#66a80f',
    ];

    addAutoImporter() {
        this.autoImporters.push(this.autoImporters.length + 1);
    }

    removeAutoImporter(importer: number) {
        this.autoImporters = this.autoImporters.filter(i => i !== importer);
    }

    getImporterColor(importerId: number): string {
        return this.colorPalette[(importerId - 1) % this.colorPalette.length];
    }

    private simpleHash(num: number): number {
        // Use a simple but effective hash function for consistent results
        let hash = num;
        hash = ((hash << 5) - hash) + num;
        hash = hash & hash; // Convert to 32-bit integer
        return Math.abs(hash);
    }
}
