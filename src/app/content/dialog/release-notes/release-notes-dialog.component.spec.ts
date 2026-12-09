import {TestBed} from '@angular/core/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {ReleaseNotesDialogComponent, ReleaseNotesDialogData} from './release-notes-dialog.component';
import {ReleaseEntry} from '../../../core/release-notes/release-notes.functions';

const RELEASES: ReleaseEntry[] = [
  {version: 'next', date: null, items: [{type: 'new', de: 'Kommt bald', en: 'Coming soon'}]},
  {
    version: '1.0.0', date: '2026-12-05', summary: {de: 'Erste Version', en: 'First version'},
    items: [
      {type: 'fixed', de: 'Fehler behoben', en: 'Bug fixed'},
      {type: 'important', de: 'Profile übernehmen', en: 'Take over profiles'},
      {type: 'new', de: 'Anzeige', en: 'Display'},
    ]
  },
];

function render(data: Partial<ReleaseNotesDialogData>) {
  const close = jasmine.createSpy('close');
  TestBed.configureTestingModule({
    imports: [ReleaseNotesDialogComponent],
    providers: [
      {provide: MatDialogRef, useValue: {close}},
      {provide: MAT_DIALOG_DATA, useValue: {entries: RELEASES, lang: 'de', appVersion: '1.0.0', mode: 'new', ...data}},
    ]
  });
  const fixture = TestBed.createComponent(ReleaseNotesDialogComponent);
  fixture.detectChanges();
  return {el: fixture.nativeElement as HTMLElement, close};
}

describe('ReleaseNotesDialogComponent', () => {
  it('shows each version with summary and items in the chosen language', () => {
    const {el} = render({});
    const releases = el.querySelectorAll('.release');
    expect(releases.length).toBe(2);
    expect(releases[1].textContent).toContain('Erste Version');
    const items = Array.from(releases[1].querySelectorAll('li')).map(li => li.textContent?.trim());
    expect(items).toEqual(['Profile übernehmen', 'Anzeige', 'Fehler behoben']);
    expect(releases[1].querySelector('.notice.warning')?.textContent).toContain('Profile übernehmen');
    expect(releases[1].querySelector('.date')?.textContent).toContain('2026');
  });

  it('uses English when asked and marks the dev version on the upcoming notes', () => {
    const {el} = render({lang: 'en', appVersion: '1.1.0-dev3'});
    expect(el.textContent).toContain('Coming soon');
    expect(el.textContent).not.toContain('Kommt bald');
    expect(el.querySelector('.release .status-badge')?.textContent).toContain('1.1.0-dev3');
  });

  it('shows the reopen hint only after an update, and closes', () => {
    const shown = render({});
    expect(shown.el.querySelector('.hint')).not.toBeNull();
    (shown.el.querySelector('button.primary') as HTMLButtonElement).click();
    expect(shown.close).toHaveBeenCalled();
  });

  it('history without the hint; empty list says so', () => {
    const {el} = render({mode: 'history', entries: []});
    expect(el.querySelector('.hint')).toBeNull();
    expect(el.querySelector('.release')).toBeNull();
    expect(el.querySelector('p.muted')).not.toBeNull();
  });
});
