import type { SensorRangeConfig } from '../../types';

export function AlertThresholds({ range, label = '查看阈值（只读）' }: { range: SensorRangeConfig; label?: string }) {
  return <details className="alert-threshold-details"><summary>{label}</summary><ul className="alert-thresholds">
    {range.bands.map((band, index) => {
      const previous = range.bands[index - 1];
      const lower = previous?.max;
      const interval = lower == null ? `${band.inclusive !== false ? '≤' : '<'} ${band.max}` : band.max == null ? `${previous.inclusive !== false ? '>' : '≥'} ${lower}` : `${previous.inclusive !== false ? '>' : '≥'} ${lower} 且 ${band.inclusive !== false ? '≤' : '<'} ${band.max}`;
      return <li key={index}>{interval} {range.unit}：{band.text}</li>;
    })}
  </ul></details>;
}
