import json
import unittest

from docker_viewer import mac_feed


class DockerFeedTests(unittest.TestCase):
    def test_native_fallback_uses_running_worker_and_preserves_every_room(self):
        data = {"sandbox": [["codex", "Codex"], ["codex-2", "Codex 2"]], "events": [],
                "rooms": {"codex": {"phase": "paused", "log": ""},
                          "codex-2": {"phase": "running", "log": json.dumps({"action": "test", "text": "Running checks"})}}}
        result = json.loads(mac_feed(json.dumps(data).encode()))
        self.assertEqual(result["rooms"], data["rooms"])
        self.assertEqual(result["events"][0]["action"], "goal")
        self.assertEqual(result["events"][-1], {"agent": "miso", "action": "test", "text": "Running checks"})

    def test_no_workers_means_no_history(self):
        body = b'{"events":[],"rooms":{},"sandbox":[]}'
        self.assertEqual(mac_feed(body), body)
