import unittest

from fleet_access import HA_SOURCES, prepare

PUBLIC = "A" * 68
LINE = (
    'from="95.140.152.42,5.129.211.150",no-agent-forwarding,'
    "no-port-forwarding,no-X11-forwarding ssh-ed25519 " + PUBLIC + " fleet\n"
)


class FleetAccessTests(unittest.TestCase):
    def test_only_existing_key_source_list_changes_and_repeated_apply_is_noop(self) -> None:
        other = "ssh-ed25519 " + "B" * 68 + " operator\n"
        original = other + LINE
        enrolled = original.replace('5.129.211.150"', "5.129.211.150," + ",".join(HA_SOURCES) + '"')
        expected = enrolled.replace("95.140.152.42,", "")
        self.assertEqual(prepare(enrolled, PUBLIC), expected)
        self.assertEqual(prepare(original, PUBLIC), expected)
        self.assertEqual(prepare(expected, PUBLIC), expected)

    def test_ambiguous_unrestricted_or_unexpected_entries_are_rejected(self) -> None:
        for original in (
            "",
            LINE * 2,
            LINE.replace("95.140.152.42,", ""),
            LINE.replace("95.140.152.42,", "5.129.211.150,"),
            LINE.replace('from="95.140.152.42,5.129.211.150",', ""),
            LINE.replace("5.129.211.150", "0.0.0.0/0"),
            LINE.replace("5.129.211.150", "192.0.2.5"),
        ):
            with self.assertRaises(ValueError):
                prepare(original, PUBLIC)
