import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable} from 'rxjs';
import {injectApiUrl, Start} from '@swimresults/angular';

/** What the server did with the places: 'kept' = not recalculated, they may be wrong now. */
export type PlacesState = 'none' | 'recalculated' | 'kept';

export interface ResultCorrection {
    /** The corrected starts. */
    starts: Start[];
    places: PlacesState;
}

/**
 * Corrections of stored results (managers of the meeting and admins).
 * Belongs in StartService of @swimresults/angular; move it there with the library's next release.
 */
@Injectable({
    providedIn: 'root'
})
export class ResultCorrectionService {
    private http = inject(HttpClient);
    private url = injectApiUrl('start_service');

    /** Sets the final time, in nanoseconds like Result.time. */
    setTime(start: Start, time: number): Observable<ResultCorrection> {
        return this.http.put<ResultCorrection>(this.resultUrl(start), {time});
    }

    /** Removes the final time; laps and reaction time stay. */
    removeTime(start: Start): Observable<ResultCorrection> {
        return this.http.delete<ResultCorrection>(this.resultUrl(start));
    }

    /** Moves final time, laps and reaction time to another start of the event; `swap` if that one has a result too. */
    move(start: Start, to: string, swap: boolean): Observable<ResultCorrection> {
        return this.http.post<ResultCorrection>(this.resultUrl(start) + '/move', {to, swap});
    }

    private resultUrl(start: Start): string {
        return `${this.url}start/meet/${encodeURIComponent(start.meeting ?? '')}/start/${start._id}/result`;
    }
}
