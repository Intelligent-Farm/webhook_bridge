"""Time-series acceptance tests, no database or clock sleeps."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core.alert_engine import advance, reset_timers, classify


class AlertEngineTests(unittest.TestCase):
    def setUp(self):
        self.rule = dict(metric='temp', enabled=True, trigger_seconds=60, recovery_seconds=30)
        self.state = {}
        self.updates = []
        self.notices = []

    def feed(self, at, value=30, sample=None):
        self.state, updates, notices = advance(
            self.state, value, at if sample is None else sample, at, self.rule)
        self.updates.extend(copy.deepcopy(updates))
        self.notices.extend(copy.deepcopy(notices))
        return updates

    def trigger(self, value=30):
        for at in (0, 20, 40, 60):
            self.feed(at, value)
        return self.state['active']['high']

    def test_short_excursions_do_not_trigger(self):
        for at in (0, 20, 40, 59):
            self.feed(at)
        self.assertEqual(self.notices, [])
        self.feed(60, 24)
        self.feed(65)
        self.assertEqual(self.state['pending']['since'], 65)
        self.assertEqual(self.state['active'], {})

    def test_trigger_boundary_merge_and_independent_recovery(self):
        record = self.trigger()
        self.assertEqual(record['level'], 'warning')
        self.assertEqual(record['started_at'], 0)
        self.assertEqual(record['triggered_at'], 60)
        self.feed(65, 33)
        self.assertEqual(len(self.notices), 1)
        self.assertEqual(self.state['active']['high']['extreme_value'], 33)
        self.feed(70, 24)
        self.feed(90, 24)
        self.assertEqual(len(self.state['active']), 1)
        recovered = self.feed(100, 24)[0]
        self.assertEqual(recovered['recovered_at'], 100)
        self.assertIsNone(recovered['acknowledged_at'])
        self.assertEqual(self.state['active'], {})

    def test_stale_gap_and_missing_reading_reset_pending(self):
        self.feed(0)
        self.feed(30)
        self.feed(66)
        self.assertEqual(self.state['pending']['since'], 66)
        self.feed(70, None)
        self.feed(80)
        self.feed(100)
        self.feed(120)
        self.assertEqual(self.notices, [])

    def test_gap_never_recovers_existing_alert(self):
        self.trigger()
        self.feed(70, 24)
        self.feed(120, 24)
        self.assertEqual(len(self.state['active']), 1)
        self.feed(140, None)
        self.assertEqual(self.state['active']['high']['current_state'], 'unknown')
        self.feed(150, 24)
        self.feed(170, 24)
        self.assertEqual(len(self.state['active']), 1)
        self.feed(180, 24)
        self.assertEqual(self.state['active'], {})

    def test_escalation_requires_continuous_severe_and_reopens_ack(self):
        self.trigger()
        self.state['active']['high'].update(acknowledged_at=61, acknowledged_by='甲', note='检查中')
        for at in (70, 90, 110):
            self.feed(at, 40)
        self.assertEqual(self.state['active']['high']['level'], 'warning')
        self.feed(130, 40)
        record = self.state['active']['high']
        self.assertEqual(record['level'], 'critical')
        self.assertEqual(record['version'], 2)
        self.assertIsNone(record['acknowledged_at'])
        self.assertEqual(len(self.notices), 2)
        self.feed(140, 30)
        self.assertEqual(self.state['active']['high']['level'], 'critical')

    def test_severe_at_first_trigger_only_if_severe_for_whole_duration(self):
        self.trigger(40)
        self.assertEqual(self.state['active']['high']['level'], 'critical')
        self.setUp()
        for at, val in ((0, 30), (20, 30), (40, 40), (60, 40)):
            self.feed(at, val)
        self.assertEqual(self.state['active']['high']['level'], 'warning')

    def test_invalid_stale_future_duplicate_and_late_samples(self):
        for val in (None, float('nan'), float('inf'), True, '30'):
            self.feed(0, val)
            self.assertEqual(self.state['pending'], None)
        self.feed(20, sample=-20)
        self.feed(30, sample=40)
        self.assertEqual(self.state['pending'], None)
        self.feed(40)
        original = copy.deepcopy(self.state)
        self.feed(45, sample=40)
        self.assertEqual(self.state, original)
        self.feed(50, sample=39)
        self.assertEqual(self.state, original)
        self.feed(60)
        self.feed(80)
        self.assertEqual(self.notices, [])

    def test_buffered_samples_cannot_accelerate_wall_clock_duration(self):
        for sample, received in ((0, 30), (20, 31), (40, 40), (60, 60)):
            self.feed(received, sample=sample)
        self.assertEqual(self.notices, [])

    def test_opposite_direction_does_not_falsely_recover(self):
        self.trigger()
        for at in (70, 90, 110, 130):
            self.feed(at, 12)
        self.assertEqual(set(self.state['active']), {'low', 'high'})
        self.assertEqual(len(self.notices), 2)

    def test_disabled_blocks_new_but_allows_existing_recovery(self):
        self.trigger()
        self.rule['enabled'] = False
        for at in (70, 90, 110, 130):
            self.feed(at, 12)
        self.assertEqual(set(self.state['active']), {'high'})
        self.feed(140, 24)
        self.feed(160, 24)
        self.feed(170, 24)
        self.assertEqual(self.state['active'], {})

    def test_rules_reset_incomplete_timers_and_preserve_records(self):
        self.trigger()
        self.feed(70, 24)
        reset_timers(self.state)
        self.feed(80, 24)
        self.feed(100, 24)
        self.assertEqual(len(self.state['active']), 1)
        self.feed(110, 24)
        self.assertEqual(self.state['active'], {})

    def test_input_state_is_not_mutated(self):
        self.feed(0)
        before = copy.deepcopy(self.state)
        advance(self.state, 40, 30, 30, self.rule)
        self.assertEqual(self.state, before)

    def test_shared_band_boundaries(self):
        self.assertEqual(classify('temp', 18), ('good', None))
        self.assertEqual(classify('temp', 28), ('good', None))
        self.assertEqual(classify('temp', 35), ('warning', 'high'))
        self.assertEqual(classify('temp', 35.1), ('alert', 'high'))
        self.assertEqual(classify('temp', 10), ('warning', 'low'))


if __name__ == '__main__':
    unittest.main()
