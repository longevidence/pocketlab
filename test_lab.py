"""Access checks with synthetic Tailscale and research data, no network required."""
import json
import subprocess
import unittest
from unittest.mock import patch

import lab


class AccessTests(unittest.TestCase):
    def test_tailnet_limits_viewers(self):
        def node(owner, ip, tags=None):
            return {"UserID": owner, "TailscaleIPs": [ip], "Tags": tags}

        me = node(1, "100.64.1.1")
        me["DNSName"] = "lab.example.ts.net."
        peers = {
            "mine": node(1, "100.64.1.2"),
            "other": node(2, "100.64.1.3"),
            "tagged": node(1, "100.64.1.4", ["tag:shared"]),
        }
        status = {"BackendState": "Running", "Self": me, "Peer": peers}
        with patch.object(subprocess, "check_output", return_value=json.dumps(status)) as cli:
            net = lab.Tailnet()
            for host in ("lab", "lab.example.ts.net", "100.64.1.1"):
                self.assertTrue(net.allows("100.64.1.2", host))
            self.assertFalse(net.allows("100.64.1.2", "arbitrary.example"))
            for ip in ("100.64.1.3", "100.64.1.4", "192.168.1.1"):
                self.assertFalse(net.allows(ip, "lab"))
            cli.side_effect = OSError("disconnected")
            net.next_check = 0
            self.assertFalse(net.allows("100.64.1.2", "lab"))

    def test_only_dated_prose(self):
        stamp = "2026-01-02T03:04:05Z "
        lines = ["thread example", "10 tool events in this turn", "ERROR example",
                 "Read [the paper](https://example.org)."]
        self.assertEqual(list(lab.progress("\n".join(stamp + line for line in lines))),
                         [stamp + "Read the paper."])


if __name__ == "__main__":
    unittest.main()
