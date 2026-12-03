import { InjectionToken } from '@angular/core';
import type { LegendTextMeasure } from '../map/legend-layout';

export { measureLegendText } from './native-legend-text-measure';

export const LEGEND_TEXT_MEASURE = new InjectionToken<LegendTextMeasure>('Legend text measure');
