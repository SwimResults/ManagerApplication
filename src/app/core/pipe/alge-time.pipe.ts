import {Pipe, PipeTransform} from '@angular/core';
import {formatAlgeTime} from '../function/manual-timing.functions';

/** ALGE time units (1/10000 s) as "m:ss,hh"; negative values give "--:--,--". */
@Pipe({
    standalone: true,
    name: 'algeTime'
})
export class AlgeTimePipe implements PipeTransform {
    transform(value: number): string {
        return formatAlgeTime(value);
    }
}
