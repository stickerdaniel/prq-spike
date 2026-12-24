import unittest

from demo.notes import search_notes


class SearchNotesTest(unittest.TestCase):
    def test_ignores_case(self):
        self.assertEqual(search_notes(["Buy milk", "Call Ann"], "MILK"), ["Buy milk"])

    def test_returns_ten_matches_by_default(self):
        notes = [f"Meeting {number}" for number in range(25)]
        self.assertEqual(search_notes(notes, "meeting"), notes[:10])

    def test_limit_changes_the_number_of_matches(self):
        notes = [f"Meeting {number}" for number in range(25)]
        self.assertEqual(search_notes(notes, "meeting", limit=3), notes[:3])
