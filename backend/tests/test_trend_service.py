"""Pure unit tests for core.trend_service."""
from datetime import datetime
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.trend_service import (
    align_timestamp,
    build_bucket_series,
    parse_trend_fields,
    resolve_custom_interval,
    resolve_preset_window,
)


class TrendServiceTests(unittest.TestCase):
    def test_parse_trend_fields_filters_unknown_and_caps_at_two(self):
        self.assertEqual(parse_trend_fields('temp, bad, co2, ph'), ['temp', 'co2'])
        self.assertEqual(parse_trend_fields('unknown'), [])

    def test_align_timestamp_handles_second_minute_and_week_buckets(self):
        dt = datetime(2026, 12, 26, 10, 27, 43, 555)
        self.assertEqual(align_timestamp(dt, '5 seconds'), datetime(2026, 12, 26, 10, 27, 40))
        self.assertEqual(align_timestamp(dt, '10 minutes'), datetime(2026, 12, 26, 10, 20, 0))
        self.assertEqual(align_timestamp(dt, '1 week'), datetime(2026, 12, 21, 0, 0, 0))

    def test_resolve_custom_and_preset_intervals(self):
        now = datetime(2026, 12, 26, 10, 0, 0)
        self.assertEqual(resolve_custom_interval(datetime(2026, 12, 25, 10, 0), now), ('1 minute', 1000))
        self.assertEqual(resolve_custom_interval(datetime(2026, 12, 20, 10, 0), now), ('1 hour', 1000))
        self.assertEqual(resolve_custom_interval(datetime(2026, 10, 1, 10, 0), now), ('1 day', 1000))
        self.assertIsNone(resolve_preset_window('bogus', now))
        self.assertEqual(resolve_preset_window('30m', now)[2:], ('5 seconds', 360))

    def test_build_bucket_series_preserves_zero_and_pads_missing_with_none(self):
        start = datetime(2026, 12, 26, 10, 0, 0)
        end = datetime(2026, 12, 26, 10, 0, 10)
        rows = [(datetime(2026, 12, 26, 10, 0, 0), 0.0, 410.256)]
        series = build_bucket_series(rows, ['temp', 'co2'], start, end, '5 seconds', limit=3)
        self.assertEqual(series['labels'], ['2026-12-26 10:00:00', '2026-12-26 10:00:05', '2026-12-26 10:00:10'])
        self.assertEqual(series['datasets']['temp'], [0.0, None, None])
        self.assertEqual(series['datasets']['co2'], [410.26, None, None])


if __name__ == '__main__':
    unittest.main()
