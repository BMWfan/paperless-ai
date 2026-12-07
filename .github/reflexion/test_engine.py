import json
import subprocess
import sys
import unittest
from pathlib import Path
from engine import MAX_STDIN_BYTES, retrieve, validate

def lesson(id="a", **kw):
    return dict(dict(id=id, tags=["docker"], trigger="build failure",
        evidence="a"*40, action="inspect build logs", status="approved",
        supersedes=None), **kw)

class EngineTests(unittest.TestCase):
    def test_relevance(self):
        a = lesson()
        self.assertEqual(retrieve([a], "docker"), [a])
        self.assertEqual(retrieve([a], "unrelated"), [])
    def test_budget(self):
        self.assertEqual(retrieve([lesson()], "docker", budget=2), [])
        self.assertEqual(retrieve([lesson()], "docker", limit=0), [])
    def test_invalid_budget(self):
        for budget in (-1, 0, 1):
            with self.assertRaises(ValueError):
                retrieve([], "docker", budget=budget)
        with self.assertRaises(ValueError):
            retrieve([], "docker", limit=-1)
    def test_credential_screen(self):
        for action in ("token=" + "x"*24, "-----BEGIN PRIVATE KEY-----", "ghp_" + "x"*30):
            with self.assertRaisesRegex(ValueError, "Potential credential"):
                validate([lesson(action=action)])
    def test_candidate(self):
        self.assertEqual(retrieve([lesson(status="candidate")], "docker"), [])
    def test_supersession(self):
        a = lesson()
        b = lesson("b", action="inspect failed build step", supersedes="a")
        self.assertEqual(retrieve([a,b], "docker"), [b])
    def test_duplicate(self):
        with self.assertRaises(ValueError):
            validate([lesson(), lesson("b", action="Inspect build logs!")])
    def test_malformed(self):
        with self.assertRaises(ValueError):
            validate([{}])
    def test_stdin_malformed_utf8(self):
        command = [sys.executable, str(Path(__file__).with_name("engine.py")), "validate", "--stdin"]
        result = subprocess.run(command, input=b"\xff", capture_output=True, timeout=5)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr, b"Expected UTF-8 lesson JSON on stdin\n")

    def test_opt_in_stdin_validation(self):
        command = [sys.executable, str(Path(__file__).with_name("engine.py"))]
        valid = json.dumps([lesson()]).encode()
        cases = (
            (["validate", "--stdin"], valid, 0, "OK"),
            (["validate", "--stdin"], b"[{}]", 1, "Invalid lesson fields"),
            (["validate", "--stdin"], b"{" * 2048, 1, "Expected UTF-8 lesson JSON"),
            (["validate", "--stdin"], b" " * (MAX_STDIN_BYTES + 1), 1, "exceeds 1 MiB"),
            (["retrieve", "--stdin"], valid, 2, "--stdin requires validate"),
            (["validate"], b"ignored", 0, "OK"),
        )
        for args, payload, expected_code, evidence in cases:
            with self.subTest(args=args, expected_code=expected_code, evidence=evidence):
                result = subprocess.run(
                    command + args, input=payload, capture_output=True, timeout=5
                )
                self.assertEqual(result.returncode, expected_code)
                self.assertIn(evidence.encode(), result.stdout + result.stderr)

    def test_order(self):
        a = lesson()
        b = lesson("b", action="verify build output")
        self.assertEqual(retrieve([b,a], "docker"), [a,b])

if __name__ == "__main__":
    unittest.main()
