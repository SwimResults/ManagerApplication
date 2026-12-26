import {Component, ChangeDetectionStrategy} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {ActiveViewModeDirective} from './active-view-mode.directive';
import {ViewModeService} from '../service/view-mode.service';

@Component({
    imports: [ActiveViewModeDirective],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
        <span class="simple" *srActiveViewMode="['simple']">simple</span>
        <span class="expert" *srActiveViewMode="['advanced', 'expert']">expert</span>
    `
})
class HostComponent {
}

describe('ActiveViewModeDirective', () => {
    it('renders only the content allowed in the current view mode', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;

        // default mode outside Electron is "simple"
        expect(element.querySelector('.simple')).not.toBeNull();
        expect(element.querySelector('.expert')).toBeNull();

        await TestBed.inject(ViewModeService).setViewMode('expert');
        fixture.detectChanges();
        expect(element.querySelector('.simple')).toBeNull();
        expect(element.querySelector('.expert')).not.toBeNull();
    });
});
