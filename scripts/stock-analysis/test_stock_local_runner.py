import datetime as dt
import json
import subprocess
import unittest
from unittest.mock import patch

import market_calendar as mc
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

    def test_market_calendar_holidays_2026_2027(self):
        # 2026-12-25 (Fri): US Christmas closed, JP open
        self.assertIsNone(mc.jp_market_holiday_reason(dt.date(2026, 12, 25)))
        self.assertEqual(mc.us_market_holiday_reason(dt.date(2026, 12, 25)), "Christmas Day")
        self.assertTrue(mc.should_skip_scheduled_run("daily", "us", dt.date(2026, 12, 25))[0])
        self.assertFalse(mc.should_skip_scheduled_run("daily", "jp", dt.date(2026, 12, 25))[0])
        self.assertFalse(mc.should_skip_scheduled_run("weekly", "all", dt.date(2026, 12, 25))[0])

        # 2026-12-31 (Thu): TSE year-end closed, US open
        self.assertIn("大晦日", mc.jp_market_holiday_reason(dt.date(2026, 12, 31)))
        self.assertIsNone(mc.us_market_holiday_reason(dt.date(2026, 12, 31)))
        self.assertTrue(mc.should_skip_scheduled_run("daily", "jp", dt.date(2026, 12, 31))[0])
        self.assertFalse(mc.should_skip_scheduled_run("daily", "us", dt.date(2026, 12, 31))[0])

        # 2027-01-01 (Fri): Both closed -> daily & weekly skip, review still runs
        self.assertTrue(mc.should_skip_scheduled_run("daily", "jp", dt.date(2027, 1, 1))[0])
        self.assertTrue(mc.should_skip_scheduled_run("daily", "us", dt.date(2027, 1, 1))[0])
        self.assertTrue(mc.should_skip_scheduled_run("weekly", "all", dt.date(2027, 1, 1))[0])
        self.assertFalse(mc.should_skip_scheduled_run("review", "all", dt.date(2027, 1, 1))[0])

        # 2027-01-04 (Mon): Both open
        self.assertIsNone(mc.jp_market_holiday_reason(dt.date(2027, 1, 4)))
        self.assertIsNone(mc.us_market_holiday_reason(dt.date(2027, 1, 4)))

        # 2027-01-18 (Mon): US MLK Day closed, JP open
        self.assertEqual(mc.us_market_holiday_reason(dt.date(2027, 1, 18)), "Martin Luther King, Jr. Day")
        self.assertIsNone(mc.jp_market_holiday_reason(dt.date(2027, 1, 18)))

        # 2026-09-22 (Tue): Japan Citizens' Holiday between Respect for the Aged Day & Autumnal Equinox
        self.assertEqual(mc.jp_market_holiday_reason(dt.date(2026, 9, 22)), "国民の休日")

        # Good Friday (2026-04-03, 2027-03-26)
        self.assertEqual(mc.us_market_holiday_reason(dt.date(2026, 4, 3)), "Good Friday")
        self.assertEqual(mc.us_market_holiday_reason(dt.date(2027, 3, 26)), "Good Friday")

    def test_main_skips_us_daily_on_holiday_without_touching_firestore(self):
        with (
            patch.object(slr, "should_skip_scheduled_run", return_value=(True, "米国市場休場日 (2026-12-25: Christmas Day)")),
            patch.object(slr, "init_firestore_local") as mock_init_db,
            patch.object(slr, "run_daily") as mock_run_daily,
        ):
            rc = slr.main(["--mode", "daily", "--market", "us"])
        self.assertEqual(rc, 0)
        mock_init_db.assert_not_called()
        mock_run_daily.assert_not_called()

    def test_main_force_overrides_holiday_skip(self):
        with (
            patch.object(slr, "should_skip_scheduled_run", return_value=(True, "米国市場休場日 (2026-12-25: Christmas Day)")),
            patch.object(slr, "init_firestore_local", return_value=object()) as mock_init_db,
            patch.object(slr, "fetch_usd_jpy_rate", return_value=160.0),
            patch.object(slr, "run_daily") as mock_run_daily,
        ):
            rc = slr.main(["--mode", "daily", "--market", "us", "--force"])
        self.assertEqual(rc, 0)
        mock_init_db.assert_called_once()
        mock_run_daily.assert_called_once()


if __name__ == "__main__":
    unittest.main()
