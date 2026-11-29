import {
  afterEveryRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, NgZone, OnInit,
  signal
} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {DisplayModel} from '../model/display-model';
import {DisplayProfile, SceneConfig} from '../model/display-profile';
import {
  clockText, computeCanvasBox, footerHasContent, computeLayout, fillCss, findScene, fontStack, formatProfileTime, gridTemplate, imageUrl,
  isTableScene, sceneTable, visibleColumns
} from '../functions/display-render.functions';
import {DisplayTableComponent} from './display-table.component';
import {DisplayPanelComponent} from './display-panel.component';
import {fitTexts} from './fit-text';

/**
 * Draws one display frame: canvas (aspect ratio, safe area, rotation, pixel mode), header, scene content and footer.
 * Pure: everything comes from the inputs (resolved profile, model, scene id); used by the display window and the
 * settings preview. Sizes are computed from its own size (ResizeObserver), not from the window.
 */
@Component({
  selector: 'sr-display-renderer',
  imports: [TranslatePipe, DisplayTableComponent, DisplayPanelComponent],
  templateUrl: './display-renderer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplayRendererComponent implements OnInit {
  profile = input.required<DisplayProfile>();
  model = input.required<DisplayModel>();
  scene = input<string>('live');

  private host = inject(ElementRef<HTMLElement>);
  private zone = inject(NgZone);
  private destroyRef = inject(DestroyRef);

  private size = signal({width: 0, height: 0});
  /** Ticks every second (clock, countdown, sponsor rotation). */
  now = signal(new Date());

  sceneConfig = computed<SceneConfig>(() => findScene(this.profile(), this.scene()));
  isTable = computed(() => isTableScene(this.sceneConfig().type));
  table = computed(() => this.isTable() ? sceneTable(this.model(), this.profile(), this.sceneConfig().type) : null);
  columns = computed(() => {
    const table = this.table();
    return table ? visibleColumns(this.profile(), this.sceneConfig().id, table.rows) : [];
  });
  box = computed(() => computeCanvasBox(this.size().width, this.size().height, this.profile()));
  layout = computed(() => {
    const profile = this.profile();
    const box = this.box();
    const table = this.table();
    const forLayout = {
      ...profile,
      header: {...profile.header, visible: profile.header.visible && !!table},
      footer: {...profile.footer, visible: footerHasContent(profile, this.model())},
    };
    return computeLayout(box.logicalWidth, box.logicalHeight, forLayout, table?.rows.length ?? 0, this.columns(), !!table);
  });
  reducedMotion = computed(() => this.profile().canvas.reducedMotion || !!this.profile().canvas.pixel?.enabled);

  canvasStyle = computed(() => {
    const p = this.profile();
    const t = p.theme;
    const box = this.box();
    const l = this.layout();
    const scene = this.sceneConfig();
    const px = (v: number) => `${v}px`;
    const solid = typeof t.background === 'string' ? t.background : '#000';
    return {
      left: px(box.x + (box.width - box.logicalWidth) / 2),
      top: px(box.y + (box.height - box.logicalHeight) / 2),
      width: px(box.logicalWidth),
      height: px(box.logicalHeight),
      transform: box.rotate ? `rotate(${box.rotate}deg)` : 'none',
      '--bg': fillCss(scene.background ?? t.background),
      '--bg-solid': solid,
      '--header-bg': fillCss(t.headerBackground),
      '--text': scene.textColor ?? t.text,
      '--muted': t.mutedText,
      '--accent': t.accent,
      '--row-bg': t.rowBackground,
      '--row-alt': t.rowAltBackground ?? t.rowBackground,
      '--sep': t.rowSeparator ?? 'transparent',
      '--hl-1': t.highlight.first,
      '--hl-2': t.highlight.second,
      '--hl-3': t.highlight.third,
      '--hl-finished': t.highlight.finished,
      '--hl-running': t.highlight.running,
      '--hl-dq': t.highlight.dq,
      '--font': fontStack(t.font.family),
      '--font-time': fontStack(t.font.timeFamily ?? t.font.family),
      '--weight': `${t.font.weight}`,
      '--name-weight': `${t.font.nameWeight}`,
      '--safe-top': px(l.safeTop),
      '--safe-right': px(l.safeRight),
      '--safe-bottom': px(l.safeBottom),
      '--safe-left': px(l.safeLeft),
      '--header-h': px(l.headerHeight),
      '--footer-h': px(l.footerHeight),
      '--header-row-h': px(l.headerRowHeight),
      '--row-h': px(l.rowHeight),
      '--gap': px(l.rowGap),
      '--fs': px(l.fontSize),
      '--fs-header': px(l.headerFontSize),
      '--fs-footer': px(l.footerFontSize),
      '--fs-header-row': px(l.headerRowFontSize),
      '--grid': gridTemplate(this.columns()),
    } as Record<string, string>;
  });

  /** Running time in the header: only in the live scene while a time is known. */
  runningTime = computed(() => {
    const model = this.model();
    return this.table()?.live && model.runningTime >= 0 ? formatProfileTime(model.runningTime, this.profile(), 'running') : '';
  });

  clock = computed(() => clockText(this.now()));

  headerSlots = computed(() => {
    const header = this.profile().header;
    return [
      {cls: 'srd-left', items: header.left},
      {cls: 'srd-center', items: header.center},
      {cls: 'srd-right', items: header.right},
    ];
  });

  constructor() {
    afterEveryRender(() => {
      fitTexts(this.host.nativeElement, this.profile().table.textOverflow === 'shrink', !!this.box().pixel);
    });
  }

  sponsor = computed(() => {
    const sponsors = this.profile().footer.sponsors;
    if (!sponsors.length) return '';
    return imageUrl(sponsors[Math.floor(this.now().getTime() / 8000) % sponsors.length]);
  });

  logoUrl = computed(() => {
    const url = this.model().meeting?.logoUrl;
    return url ? imageUrl(url) : '';
  });

  ngOnInit() {
    const element = this.host.nativeElement as HTMLElement;
    const update = () => this.size.set({width: element.clientWidth, height: element.clientHeight});
    update();
    const observer = new ResizeObserver(() => this.zone.run(update));
    observer.observe(element);
    const timer = setInterval(() => this.now.set(new Date()), 1000);
    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      clearInterval(timer);
    });
  }
}
