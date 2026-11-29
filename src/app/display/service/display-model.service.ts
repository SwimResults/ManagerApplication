import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {createEmptyDisplayModel, DisplayModel} from '../model/display-model';

/**
 * The current DisplayModel in every window.
 * The main window publishes (DisplayDataService); main.js keeps the latest model and notifies all other windows,
 * which re-read it (notify-then-query, like alge:*). In the browser (no Electron) it is in-memory only.
 */
@Injectable({
  providedIn: 'root'
})
export class DisplayModelService {
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  private modelSubject = new BehaviorSubject<DisplayModel>(createEmptyDisplayModel());
  model = this.modelSubject.asObservable();

  get modelValue(): DisplayModel {
    return this.modelSubject.value;
  }

  constructor() {
    const ipc = this.ipc();
    if (!ipc) return;
    ipc.on('display:model-changed', () => void this.fetch());
    void this.fetch();
  }

  /** Main window only. */
  publish(model: DisplayModel) {
    this.modelSubject.next(model);
    try {
      this.ipc()?.send('display:update-model', model);
    } catch (error) {
      console.error('[DisplayModelService] Error sending model:', error);
    }
  }

  private async fetch() {
    try {
      const model: DisplayModel | null = await this.ipc()!.invoke('display:get-model');
      if (!model || model.version === this.modelSubject.value.version) return;
      this.ngZone.run(() => this.modelSubject.next(model));
    } catch (error) {
      console.warn('[DisplayModelService] Error fetching model:', error);
    }
  }

  private ipc() {
    return this.electron.isElectron && this.electron.ipcRenderer ? this.electron.ipcRenderer : null;
  }
}
