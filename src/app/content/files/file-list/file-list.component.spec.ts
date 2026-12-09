import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FileListComponent} from './file-list.component';

describe('FileListComponent', () => {
    let fixture: ComponentFixture<FileListComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({imports: [FileListComponent]}).compileComponents();
        fixture = TestBed.createComponent(FileListComponent);
        fixture.detectChanges();
    });

    it('asks for a meeting when none is selected', () => {
        expect(fixture.nativeElement.textContent).toContain('FILE_MANAGEMENT.NO_MEETING');
    });
});
