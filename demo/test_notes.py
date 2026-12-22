import unittest

from notes import search_notes


class SearchNotesTest(unittest.TestCase):
    def test_ignores_case(self):
        self.assertEqual(search_notes(["Buy milk", "Call Ann"], "MILK"), ["Buy milk"])


if __name__ == "__main__":
    unittest.main()
