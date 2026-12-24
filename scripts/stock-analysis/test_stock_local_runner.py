import json
import subprocess
import unittest
from unittest.mock import patch

import stock_local_runner as slr


class StockLocalRunnerTests(unittest.TestCase):
    def test_extract_cli_response_skips_leading_warnings(self):
        raw = (
            "Warning: Basic terminal detected (TERM=dumb).\n"
            "YOLO mode is enabled.\n"
            + json.dumps({"session_id": "abc", "response": "## 地合い\nOK", "stats": {}}, ensure_ascii=False)
        )
        self.assertEqual(slr.extract_cli_response(raw), "## 地合い\nOK")

    def test_extract_cli_response_plain_fallback(self):
        self.assertEqual(slr.extract_cli_response("plain text answer"), "plain text answer")

    def test_gemini_cli_client_generate_returns_zero_api_usage(self):
        fake_stdout = "Warning: test\n" + json.dumps({"response": "判定結果です"})
        fake_proc = subprocess.CompletedProcess(args=["gemini"], returncode=0, stdout=fake_stdout, stderr="")
        with patch.object(slr.subprocess, "run", return_value=fake_proc) as mock_run:
            client = slr.GeminiCliClient(model="gemini-4-neon", gemini_bin="/usr/bin/gemini", node_bin="/usr/bin/node")
            answer, meta = client.generate("SYS", "USER")

        self.assertEqual(answer, "判定結果です")
        self.assertEqual(meta["usageMetadata"], {})
        self.assertEqual(meta["modelVersion"], "gemini-4-neon (local-agy)")
        called_cmd = mock_run.call_args[0][0]
        self.assertIn("--dangerously-skip-permissions", called_cmd)
        self.assertIn("--print", called_cmd)
        self.assertIn("gemini-4-neon", called_cmd)


if __name__ == "__main__":
    unittest.main()
