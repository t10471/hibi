import unittest
from pathlib import Path

from run_pipeline import (
    AI_KNOWLEDGE_TAG,
    SKILLS_DIR,
    calculate_cost_usd,
    effective_scenario_status,
    ensure_concrete_schedule,
    extract_answer_text,
    format_knowledge_for_prompt,
    load_skill_prompt,
    merge_updated_steps,
    normalize_symbol_key,
    parse_action_payload,
    parse_learned_knowledge,
    parse_verdicts_json,
    save_learned_knowledge,
    should_run_automation,
    strip_verdicts_block,
)


class StockPipelineTest(unittest.TestCase):
    def test_load_all_five_skills(self) -> None:
        expected = [
            "stock-market-analyzer",
            "sector-analyzer",
            "stock-screener",
            "midterm-stock-planner",
            "stock-risk-gatekeeper",
        ]
        for name in expected:
            prompt = load_skill_prompt(name, SKILLS_DIR)
            self.assertTrue(len(prompt) > 200, f"Skill {name} should not be empty")
            self.assertFalse(prompt.startswith("---"), f"Frontmatter should be stripped for {name}")

    def test_calculate_cost_usd_models(self) -> None:
        neon = calculate_cost_usd("gemini-4-neon", 1_000_000, 500_000, 500_000)
        self.assertAlmostEqual(neon, 18.0, places=4)

        hydrogen = calculate_cost_usd("gemini-4-hydrogen", 1_000_000, 500_000, 500_000)
        self.assertAlmostEqual(hydrogen, 9.0, places=4)

        flash38 = calculate_cost_usd("gemini-3.8-flash", 1_000_000, 500_000, 500_000)
        self.assertAlmostEqual(flash38, 4.5, places=4)

        flash35 = calculate_cost_usd("gemini-3.5-flash-lite", 1_000_000, 600_000, 400_000)
        self.assertAlmostEqual(flash35, 2.8, places=4)

    def test_should_run_automation_guard(self) -> None:
        self.assertEqual(should_run_automation(None, None)[0], True)
        self.assertEqual(should_run_automation({"enabled": False}, None)[0], False)
        self.assertEqual(
            should_run_automation({"enabled": True, "monthlyBudgetJpy": 1000}, {"estimatedCostUsd": 6.30}, usd_to_jpy=159.0)[0],
            False,
        )
        self.assertEqual(
            should_run_automation({"enabled": True, "monthlyBudgetJpy": 1000}, {"estimatedCostUsd": 3.0}, usd_to_jpy=159.0)[0],
            True,
        )
        self.assertEqual(
            should_run_automation({"enabled": True, "monthlyBudgetJpy": 0}, {"estimatedCostUsd": 20.0})[0],
            True,
        )

    def test_extract_answer_text_filters_thoughts(self) -> None:
        payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"thought": True, "text": "internal reasoning"},
                            {"text": "Final market summary"},
                        ]
                    }
                }
            ]
        }
        self.assertEqual(extract_answer_text(payload), "Final market summary")

    def test_parse_and_strip_verdicts_json(self) -> None:
        raw = (
            "## 判定結果\n本文\n\n"
            "```json\n"
            '[{"symbol": "NFLX", "verdict": "wait", "oneLiner": "様子見"}, {"symbol": "INVALID", "verdict": "MAYBE"}]\n'
            "```"
        )
        verdicts = parse_verdicts_json(raw)
        self.assertEqual(len(verdicts), 1)
        self.assertEqual(verdicts[0]["symbol"], "NFLX")
        self.assertEqual(verdicts[0]["verdict"], "WAIT")
        self.assertEqual(strip_verdicts_block(raw), "## 判定結果\n本文")

    def test_parse_action_payload_and_effective_status(self) -> None:
        self.assertEqual(effective_scenario_status({"status": "HOLDING"}), "HOLDING")
        # Even if legacy/stale status == "WATCH", done step means HOLDING unless ARCHIVED.
        self.assertEqual(effective_scenario_status({"status": "WATCH", "steps": [{"isDone": True}]}), "HOLDING")
        self.assertEqual(effective_scenario_status({"status": "ARCHIVED", "steps": [{"isDone": True}]}), "ARCHIVED")
        self.assertEqual(effective_scenario_status({"steps": [{"isDone": True}]}), "HOLDING")
        self.assertEqual(effective_scenario_status({"steps": [{"isDone": False}]}), "WATCH")

        raw = (
            "## アクション判断\n本文\n\n"
            "```json\n"
            '{"actions": [{"symbol": "GOOGL", "status": "HOLDING", "verdict": "add", "score": 76, '
            '"scoreBreakdown": {"price": 25, "timing": 12, "technical": 14, "event": 9, "fundamental": 16}, "oneLiner": "現在$281.50(+1.2%)押し目"}], '
            '"newWatchCandidates": [{"symbol": "TSM", "market": "NYSE", "name": "TSMC", "targetHorizon": "$180", "reason": "AI需要"}]}\n'
            "```"
        )
        actions, candidates = parse_action_payload(raw)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]["verdict"], "ADD")
        self.assertEqual(actions[0]["score"], 76)
        self.assertEqual(actions[0]["entryTier"], "FULL")
        self.assertFalse(actions[0]["gateBlocked"])
        self.assertEqual(actions[0]["currentPrice"], "$281.50(+1.2%)")

        # Gate enforcement: even if total score >= 70, low chart/event/fundamental blocks BUY/ADD & caps score at 59.
        gate_raw = (
            "```json\n"
            '{"actions": ['
            '{"symbol": "FALL", "status": "WATCH", "verdict": "BUY", "score": 72, '
            '"scoreBreakdown": {"price": 30, "timing": 14, "technical": 8, "event": 12, "fundamental": 18}, "oneLiner": "急落"}, '
            '{"symbol": "TRIAL", "status": "WATCH", "verdict": "BUY", "score": 65, '
            '"scoreBreakdown": {"price": 20, "timing": 11, "technical": 12, "event": 8, "fundamental": 14}, "oneLiner": "打診"}'
            ']}\n'
            "```"
        )
        gated_actions, _ = parse_action_payload(gate_raw)
        self.assertEqual(gated_actions[0]["verdict"], "WATCH")
        self.assertEqual(gated_actions[0]["score"], 59)
        self.assertTrue(gated_actions[0]["gateBlocked"])
        self.assertEqual(gated_actions[0]["entryTier"], "BLOCKED")
        self.assertEqual(gated_actions[1]["verdict"], "BUY")
        self.assertEqual(gated_actions[1]["entryTier"], "TRIAL")
        self.assertFalse(gated_actions[1]["gateBlocked"])
        self.assertEqual(actions[0]["scoreBreakdown"]["price"], 25)
        self.assertEqual(actions[0]["scoreBreakdown"]["event"], 9)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["symbol"], "TSM")
        self.assertEqual(strip_verdicts_block(raw), "## アクション判断\n本文")

    def test_parse_market_watch_candidates_json(self) -> None:
        raw = (
            "## 本日のマーケット地合いとセクター動向\n"
            "半導体・電力インフラへ資金流入。\n\n"
            "```json\n"
            '{\n'
            '  "newWatchCandidates": [\n'
            '    {"symbol": "nvda", "market": "nasdaq", "name": "NVIDIA", "targetHorizon": "$125押し目", "reason": "AI GPU需要継続"},\n'
            '    {"symbol": "CEG", "market": "NASDAQ", "name": "Constellation Energy", "targetHorizon": "決算後調整待ち", "reason": "データセンター電力需要"}\n'
            '  ]\n'
            '}\n'
            "```"
        )
        actions, candidates = parse_action_payload(raw)
        self.assertEqual(actions, [])
        self.assertEqual(len(candidates), 2)
        self.assertEqual(candidates[0]["symbol"], "NVDA")
        self.assertEqual(candidates[0]["market"], "NASDAQ")
        self.assertEqual(candidates[1]["symbol"], "CEG")
        self.assertEqual(
            strip_verdicts_block(raw),
            "## 本日のマーケット地合いとセクター動向\n半導体・電力インフラへ資金流入。",
        )
        # Fallback 2-step schedule with concrete YYYY-MM-DD notifyDate is generated when omitted
        self.assertEqual(len(candidates[0]["steps"]), 2)
        self.assertEqual(candidates[0]["steps"][0]["step"], 1)
        self.assertEqual(candidates[0]["steps"][1]["step"], 2)
        self.assertRegex(candidates[0]["steps"][0]["notifyDate"], r"^\d{4}-\d{2}-\d{2}$")
        self.assertRegex(candidates[0]["steps"][1]["notifyDate"], r"^\d{4}-\d{2}-\d{2}$")

    def test_watch_candidate_steps_and_merge_updated_steps(self) -> None:
        raw = (
            "## 判断\n本文\n\n"
            "```json\n"
            "{\n"
            '  "actions": [{\n'
            '    "symbol": "8766",\n'
            '    "status": "HOLDING",\n'
            '    "verdict": "HOLD",\n'
            '    "oneLiner": "押し目待ち",\n'
            '    "updatedSteps": [\n'
            '      {"step": 1, "period": "12月利上げ確認後", "ratio": "50%", "aim": "2回目買い増し", "condition": "550円付近維持"}\n'
            "    ]\n"
            "  }],\n"
            '  "newWatchCandidates": [{\n'
            '    "symbol": "AVGO",\n'
            '    "market": "NASDAQ",\n'
            '    "name": "Broadcom",\n'
            '    "targetHorizon": "$160〜180",\n'
            '    "reason": "AIネットワーク需要",\n'
            '    "steps": [\n'
            '      {"step": 1, "period": "初回打診", "ratio": "30%", "aim": "打診", "condition": "$170押し目"},\n'
            '      {"step": 2, "period": "決算後", "ratio": "40%", "aim": "本玉", "condition": "$160支持確認"},\n'
            '      {"step": 3, "period": "上抜け", "ratio": "30%", "aim": "追撃", "condition": "高値ブレイク"}\n'
            "    ]\n"
            "  }]\n"
            "}\n"
            "```"
        )
        actions, candidates = parse_action_payload(raw)
        self.assertEqual(len(candidates[0]["steps"]), 3)
        self.assertEqual(candidates[0]["steps"][2]["ratio"], "30%")
        existing = [
            {"step": 1, "period": "初回", "ratio": "40%", "aim": "打診済", "condition": "600円", "isDone": True, "isNotified": False},
            {"step": 2, "period": "旧予定", "ratio": "60%", "aim": "古い計画", "condition": "500円", "isDone": False, "isNotified": False},
        ]
        merged = merge_updated_steps(existing, actions[0]["updatedSteps"])
        self.assertIsNotNone(merged)
        assert merged is not None
        self.assertEqual(len(merged), 2)
        self.assertTrue(merged[0]["isDone"])
        self.assertEqual(merged[1]["step"], 2)
        self.assertEqual(merged[1]["condition"], "550円付近維持")
        self.assertFalse(merged[1]["isDone"])
        self.assertIsNone(merge_updated_steps(existing, []))

        # Safety net expands 1-step placeholders with blank notifyDate into 2 concrete dated steps
        placeholder = [
            {"step": 1, "period": "押し目・条件合致時", "notifyDate": "", "ratio": "50%", "aim": "打診", "condition": "555円", "isDone": False}
        ]
        ensured = ensure_concrete_schedule(placeholder, "555〜575円", "現在592円→調整待ち")
        self.assertIsNotNone(ensured)
        assert ensured is not None
        self.assertEqual(len(ensured), 2)
        self.assertRegex(ensured[0]["notifyDate"], r"^\d{4}-\d{2}-\d{2}$")
        self.assertRegex(ensured[1]["notifyDate"], r"^\d{4}-\d{2}-\d{2}$")
        # Already concrete >=2-step schedule needs no rewrite
        self.assertIsNone(ensure_concrete_schedule(ensured, "555〜575円", "現在592円"))

        # Symbol normalization handles .T / :TYO / parenthesized tickers and trailing commas
        self.assertEqual(normalize_symbol_key("8766.T"), "8766")
        self.assertEqual(normalize_symbol_key("Vertiv (VRT:NYSE)"), "VRT")
        comma_json = '```json\n{"actions": [{"symbol": "8766.T", "verdict": "WATCH", "oneLiner": "テスト",},]}\n```'
        parsed_actions, _ = parse_action_payload(comma_json)
        self.assertEqual(len(parsed_actions), 1)
        self.assertEqual(normalize_symbol_key(parsed_actions[0]["symbol"]), "8766")

        # Truncated/unclosed JSON still recovers complete action objects cleanly
        truncated = (
            "## 結論\nサマリー\n\n```json\n"
            '{"actions": [{"symbol": "8766", "status": "WATCH", "verdict": "WATCH", "oneLiner": "現在590円→575円待ち"}, '
            '{"symbol": "VRT", "status": "WATCH", "verdict": "BUY"'
        )
        rec_actions, _ = parse_action_payload(truncated)
        self.assertEqual(len(rec_actions), 1)
        self.assertEqual(rec_actions[0]["symbol"], "8766")
        self.assertEqual(strip_verdicts_block(truncated), "## 結論\nサマリー")

    def test_knowledge_formatting_parsing_and_safe_pruning(self) -> None:
        formatted = format_knowledge_for_prompt(
            [
                {"title": "通常メモ", "category": "その他", "content": "補助", "isPinned": False, "updatedAt": "2026-11-26"},
                {"title": "決算跨ぎ禁止", "category": "リスク管理", "content": "直前新規は控える", "isPinned": True, "updatedAt": "2026-11-01"},
            ]
        )
        lines = formatted.splitlines()
        self.assertEqual(len(lines), 2)
        self.assertIn("📌 固定原則", lines[0])
        self.assertIn("決算跨ぎ禁止", lines[0])

        raw = (
            "## 週次\n本文\n\n```json\n"
            '{"newWatchCandidates": [], "learnedKnowledge": ['
            '{"title": "利上げ局面では高PER抑制", "category": "マクロ・指標", "content": "割引率上昇に注意"}, '
            '{"title": "カテゴリフォールバック", "category": "未知カテゴリ", "content": "テスト"}, '
            '{"title": "3件目は切り捨て", "category": "その他", "content": "無視される"}'
            "]}\n```"
        )
        lessons = parse_learned_knowledge(raw)
        self.assertEqual(len(lessons), 2)
        self.assertEqual(lessons[1]["category"], "その他")

        # In-memory Firestore stub verifying manual and pinned items are NEVER deleted
        class FakeRef:
            def __init__(self, doc_id: str, store: dict[str, dict]) -> None:
                self.id = doc_id
                self._store = store

            def delete(self) -> None:
                self._store.pop(self.id, None)

        class FakeSnap:
            def __init__(self, doc_id: str, data: dict, store: dict[str, dict]) -> None:
                self.id = doc_id
                self._data = data
                self.reference = FakeRef(doc_id, store)

            def to_dict(self) -> dict:
                return dict(self._data)

        class FakeCol:
            def __init__(self, store: dict[str, dict]) -> None:
                self._store = store
                self._seq = 100

            def stream(self):
                return [FakeSnap(k, v, self._store) for k, v in list(self._store.items())]

            def add(self, data: dict):
                self._seq += 1
                doc_id = f"doc_{self._seq}"
                self._store[doc_id] = dict(data)
                return (None, FakeRef(doc_id, self._store))

        class FakeDB:
            def __init__(self, store: dict[str, dict]) -> None:
                self._store = store

            def collection(self, name: str):
                assert name == "stock_knowledge"
                return FakeCol(self._store)

        store = {
            "manual_unpinned": {"title": "手動メモ", "tags": ["マイルール"], "isPinned": False, "updatedAt": "2026-01-01"},
            "ai_pinned": {"title": "AI固定ルール", "tags": [AI_KNOWLEDGE_TAG], "isPinned": True, "updatedAt": "2026-02-01"},
            "ai_old_1": {"title": "古いAI1", "tags": [AI_KNOWLEDGE_TAG], "isPinned": False, "updatedAt": "2026-03-01"},
            "ai_old_2": {"title": "古いAI2", "tags": [AI_KNOWLEDGE_TAG], "isPinned": False, "updatedAt": "2026-04-01"},
        }
        stats = save_learned_knowledge(
            FakeDB(store),
            [
                {"title": "手動メモ", "category": "その他", "content": "重複スキップ"},
                {"title": "新しいAI教訓", "category": "リスク管理", "content": "具体教訓"},
            ],
            max_ai_unpinned=2,
        )
        self.assertEqual(stats, {"added": 1, "pruned": 1})
        self.assertIn("manual_unpinned", store)
        self.assertIn("ai_pinned", store)
        self.assertNotIn("ai_old_1", store)
        self.assertIn("ai_old_2", store)

    def test_fear_bypass_unlocks_chart_gate_when_all_conditions_met(self):
        payload = """```json
        {"actions": [{
            "symbol": "TEM",
            "status": "WATCH",
            "verdict": "BUY",
            "score": 76,
            "scoreBreakdown": {"price": 30, "timing": 10, "technical": 6, "event": 12, "fundamental": 18},
            "fearBypass": true,
            "fearBypassReason": "F&G=18(Extreme Fear)・関税ショック連れ安で同社業績に影響なし",
            "oneLiner": "総合76点｜Fear連れ安で目標買値以下、前提堅調のため逆張り本買い"
        }]}
        ```"""
        actions, _ = parse_action_payload(payload)
        self.assertEqual(len(actions), 1)
        a = actions[0]
        self.assertFalse(a["gateBlocked"])
        self.assertTrue(a["fearBypass"])
        self.assertEqual(a["verdict"], "BUY")
        self.assertEqual(a["score"], 76)
        self.assertEqual(a["entryTier"], "FULL")

    def test_fear_bypass_rejected_if_fundamental_or_price_or_event_fails(self):
        # fundamental=14 (<16) -> bypass must be rejected
        payload_low_fund = """```json
        {"actions": [{
            "symbol": "AAA",
            "status": "WATCH",
            "verdict": "BUY",
            "score": 72,
            "scoreBreakdown": {"price": 28, "timing": 12, "technical": 6, "event": 12, "fundamental": 14},
            "fearBypass": true,
            "fearBypassReason": "F&G=20",
            "oneLiner": "前提やや懸念"
        }]}
        ```"""
        a1 = parse_action_payload(payload_low_fund)[0][0]
        self.assertTrue(a1["gateBlocked"])
        self.assertFalse(a1["fearBypass"])
        self.assertEqual(a1["verdict"], "WATCH")
        self.assertEqual(a1["score"], 59)

        # price=20 (<24) -> bypass must be rejected
        payload_high_price = """```json
        {"actions": [{
            "symbol": "BBB",
            "status": "WATCH",
            "verdict": "BUY",
            "score": 72,
            "scoreBreakdown": {"price": 20, "timing": 14, "technical": 6, "event": 14, "fundamental": 18},
            "fearBypass": true,
            "fearBypassReason": "F&G=20",
            "oneLiner": "まだ目標買値超"
        }]}
        ```"""
        a2 = parse_action_payload(payload_high_price)[0][0]
        self.assertTrue(a2["gateBlocked"])
        self.assertFalse(a2["fearBypass"])
        self.assertEqual(a2["score"], 59)

        # event=4 (<=5) -> never bypassable
        payload_event_ng = """```json
        {"actions": [{
            "symbol": "CCC",
            "status": "WATCH",
            "verdict": "BUY",
            "score": 72,
            "scoreBreakdown": {"price": 30, "timing": 14, "technical": 6, "event": 4, "fundamental": 18},
            "fearBypass": true,
            "fearBypassReason": "F&G=15",
            "oneLiner": "明日決算"
        }]}
        ```"""
        a3 = parse_action_payload(payload_event_ng)[0][0]
        self.assertTrue(a3["gateBlocked"])
        self.assertFalse(a3["fearBypass"])
        self.assertEqual(a3["score"], 59)

    def test_parse_target_price_and_growth_scenario(self):
        payload = """```json
        {
          "actions": [{
            "symbol": "ISRG",
            "status": "HOLDING",
            "verdict": "ADD",
            "score": 75,
            "scoreBreakdown": {"price": 20, "timing": 14, "technical": 16, "event": 7, "fundamental": 18},
            "targetPrice": "$550〜$600 (+30% / 2〜3年)",
            "growthScenario": "da Vinci 5 導入加速と消耗品リカーリング売上+18%成長でEPS拡大",
            "oneLiner": "総合75点"
          }],
          "newWatchCandidates": [{
            "symbol": "PANW",
            "market": "NASDAQ",
            "name": "Palo Alto Networks",
            "targetHorizon": "現在$190 / 狙い目$175〜$182（2〜3年）",
            "targetPrice": "$240〜$260 (+30% / 2〜3年)",
            "growthScenario": "プラットフォーム統合とAIセキュリティARR年率+25%成長で高マージン拡大",
            "reason": "サイバーセキュリティ構造追い風"
          }]
        }
        ```"""
        actions, cands = parse_action_payload(payload)
        self.assertEqual(actions[0]["targetPrice"], "$550〜$600 (+30% / 2〜3年)")
        self.assertIn("da Vinci 5", actions[0]["growthScenario"])
        self.assertEqual(cands[0]["targetPrice"], "$240〜$260 (+30% / 2〜3年)")
        self.assertIn("ARR年率+25%", cands[0]["growthScenario"])

    def test_sell_verdict_preserved_when_fundamental_gate_blocked(self):
        payload = """```json
        {
          "actions": [{
            "symbol": "XYZ",
            "status": "HOLDING",
            "verdict": "SELL",
            "score": 42,
            "scoreBreakdown": {"price": 18, "timing": 8, "technical": 6, "event": 6, "fundamental": 4},
            "oneLiner": "総合42点｜ガイダンス大幅下方修正で前提崩壊、撤退売り推奨"
          }]
        }
        ```"""
        actions, _ = parse_action_payload(payload)
        self.assertEqual(len(actions), 1)
        a = actions[0]
        self.assertEqual(a["verdict"], "SELL")
        self.assertTrue(a["gateBlocked"])
        self.assertEqual(a["score"], 42)
        self.assertTrue(any("前提崩壊" in r for r in a["gateReasons"]))

    def test_simple_three_gate_blocks_above_zone_chasing(self):
        payload = """```json
        {
          "actions": [{
            "symbol": "VRT",
            "status": "HOLDING",
            "verdict": "ADD",
            "currentPrice": "$191.81 (+0.78%)",
            "targetBuyUpper": "$178",
            "priceDiffPct": 7.76,
            "priceZone": "ABOVE_ZONE",
            "gates": {"premise": "OK", "event": "OK", "knife": "OK"},
            "oneLiner": "現在$191.81（上限$178比+7.8%）｜高値圏のため押し目待ち"
          }]
        }
        ```"""
        actions, _ = parse_action_payload(payload)
        self.assertEqual(len(actions), 1)
        a = actions[0]
        self.assertEqual(a["verdict"], "HOLD")
        self.assertFalse(a["gateBlocked"])
        self.assertEqual(a["entryTier"], "WAIT")
        self.assertEqual(a["priceZone"], "ABOVE_ZONE")
        self.assertNotIn("score", a)

    def test_simple_three_gate_allows_in_zone_full_and_near_zone_trial(self):
        payload = """```json
        {
          "actions": [
            {
              "symbol": "ISRG",
              "status": "HOLDING",
              "verdict": "HOLD",
              "targetBuyUpper": "$405",
              "priceDiffPct": -1.2,
              "priceZone": "IN_ZONE",
              "gates": {"premise": "OK", "event": "OK", "knife": "OK"},
              "oneLiner": "買いたい金額圏内で下げ止まり確認"
            },
            {
              "symbol": "6506",
              "status": "WATCH",
              "verdict": "BUY",
              "targetBuyUpper": "4,000円",
              "priceDiffPct": 1.8,
              "priceZone": "NEAR_ZONE",
              "gates": {"premise": "OK", "event": "OK", "knife": "OK"},
              "oneLiner": "上限+1.8%でお試し圏"
            }
          ]
        }
        ```"""
        actions, _ = parse_action_payload(payload)
        self.assertEqual(actions[0]["verdict"], "ADD")
        self.assertEqual(actions[0]["entryTier"], "FULL")
        self.assertEqual(actions[1]["verdict"], "BUY")
        self.assertEqual(actions[1]["entryTier"], "TRIAL")

    def test_simple_three_gate_blocks_falling_knife_and_premise(self):
        payload = """```json
        {
          "actions": [
            {
              "symbol": "TEM",
              "status": "HOLDING",
              "verdict": "ADD",
              "targetBuyUpper": "$60",
              "priceDiffPct": -5.0,
              "priceZone": "IN_ZONE",
              "gates": {"premise": "OK", "event": "OK", "knife": "NG"},
              "oneLiner": "急落中で下げ止まり未確認"
            },
            {
              "symbol": "BAD",
              "status": "HOLDING",
              "verdict": "HOLD",
              "targetBuyUpper": "$50",
              "priceDiffPct": -10.0,
              "priceZone": "IN_ZONE",
              "gates": {"premise": "NG", "event": "OK", "knife": "OK"},
              "oneLiner": "下方修正で前提崩壊"
            }
          ]
        }
        ```"""
        actions, _ = parse_action_payload(payload)
        self.assertEqual(actions[0]["verdict"], "HOLD")
        self.assertTrue(actions[0]["gateBlocked"])
        self.assertEqual(actions[0]["entryTier"], "BLOCKED")
        self.assertEqual(actions[1]["verdict"], "SELL")
        self.assertTrue(actions[1]["gateBlocked"])

    def test_market_data_classify_and_knife_analysis(self):
        from market_data import analyze_ohlcv_rows, classify_market, to_yfinance_ticker

        self.assertEqual(classify_market("6506", "TYO"), "jp")
        self.assertEqual(classify_market("581A", "TYO"), "jp")
        self.assertEqual(classify_market("ISRG", "NASDAQ"), "us")
        self.assertEqual(to_yfinance_ticker("581A", "TYO"), "581A.T")
        self.assertEqual(to_yfinance_ticker("VRT", "NYSE"), "VRT")

        # Falling knife: heavy drop making a new low on high volume
        knife_rows = [
            {"date": f"2026-12-{i:02d}", "open": 100.0, "high": 102.0, "low": 98.0, "close": 100.0, "volume": 1000.0}
            for i in range(1, 7)
        ] + [
            {"date": "2026-12-07", "open": 99.0, "high": 99.5, "low": 92.0, "close": 92.5, "volume": 2500.0},
        ]
        snap_knife = analyze_ohlcv_rows(knife_rows, currency="USD")
        self.assertEqual(snap_knife["knifeStatus"], "FALLING_KNIFE")

        # Stabilized: 2 consecutive days holding above low with bullish close
        stab_rows = knife_rows + [
            {"date": "2026-12-08", "open": 93.0, "high": 95.0, "low": 92.5, "close": 94.5, "volume": 1200.0},
            {"date": "2026-12-09", "open": 94.0, "high": 96.0, "low": 93.5, "close": 95.5, "volume": 900.0},
        ]
        snap_stab = analyze_ohlcv_rows(stab_rows, currency="USD")
        self.assertEqual(snap_stab["knifeStatus"], "STABILIZED")
        self.assertGreaterEqual(snap_stab["noNewLowDays"], 2)

    def test_detect_technical_signals_sakata_and_crosses(self):
        from market_data import detect_technical_signals

        # 赤三兵 (Three White Soldiers)
        akasanpei_rows = [
            {"date": "2026-12-01", "open": 100.0, "high": 104.0, "low": 99.0, "close": 103.0, "volume": 1000.0},
            {"date": "2026-12-02", "open": 103.0, "high": 107.0, "low": 102.0, "close": 106.0, "volume": 1100.0},
            {"date": "2026-12-03", "open": 106.0, "high": 110.0, "low": 105.0, "close": 109.0, "volume": 1200.0},
        ]
        sigs = detect_technical_signals(akasanpei_rows)
        names = [s["name"] for s in sigs]
        self.assertIn("赤三兵(酒田)", names)

        # 5/25日 ゴールデンクロス: 25日間下落→横ばい後に急上昇して5DMAが25DMAを上抜け
        gc_rows = []
        for i in range(25):
            c = 100.0 - i * 0.5
            gc_rows.append({"date": f"d{i}", "open": c + 0.2, "high": c + 1.0, "low": c - 1.0, "close": c, "volume": 1000.0})
        for j, c in enumerate([89.0, 91.0, 94.0, 98.0, 105.0]):
            gc_rows.append({"date": f"u{j}", "open": c - 1.0, "high": c + 1.0, "low": c - 1.5, "close": c, "volume": 1500.0})
        gc_names = [s["name"] for s in detect_technical_signals(gc_rows)]
        self.assertIn("ゴールデンクロス(5/25日)", gc_names)

    def test_compute_action_suggestion_matrix(self):
        from scenario_parser import compute_action_suggestion

        ok_gates = {"premise": "OK", "event": "OK", "knife": "OK"}
        self.assertIn(
            "予定枠フル(100%)",
            compute_action_suggestion("ADD", ok_gates, "IN_ZONE", False, [], [{"name": "赤三兵", "kind": "BULL"}]),
        )
        self.assertIn(
            "半分(50%)",
            compute_action_suggestion("ADD", ok_gates, "IN_ZONE", False, [], [{"name": "デッドクロス", "kind": "BEAR"}]),
        )
        self.assertIn(
            "半分(50%)で今乗る",
            compute_action_suggestion("ADD", ok_gates, "NEAR_ZONE", False, [], [{"name": "GC", "kind": "BULL"}]),
        )
        self.assertIn(
            "見送り",
            compute_action_suggestion("HOLD", ok_gates, "NEAR_ZONE", False, [], [{"name": "長い上ヒゲ", "kind": "BEAR"}]),
        )
        self.assertIn(
            "買わない",
            compute_action_suggestion("HOLD", ok_gates, "ABOVE_ZONE", False, [], [{"name": "GC", "kind": "BULL"}]),
        )

    def test_schedule_early_downgrade_one_tier(self):
        import datetime as dt
        from scenario_parser import apply_schedule_early_downgrade, compute_action_suggestion

        ok_gates = {"premise": "OK", "event": "OK", "knife": "OK"}
        steps_far = [
            {"step": 1, "isDone": True, "notifyDate": "2026-12-09"},
            {"step": 2, "isDone": False, "notifyDate": "2027-01-20"},
        ]
        # TRIAL (NEAR_ZONE ADD) + 28 days early -> downgraded to WAIT (HOLD)
        v_trial = {"verdict": "ADD", "entryTier": "TRIAL", "priceZone": "NEAR_ZONE", "gateBlocked": False}
        apply_schedule_early_downgrade(v_trial, steps_far, base_date=dt.date(2026, 12, 23), is_holding=True)
        self.assertTrue(v_trial["scheduleEarly"])
        self.assertEqual(v_trial["nextStepNotifyDate"], "2027-01-20")
        self.assertEqual(v_trial["verdict"], "HOLD")
        self.assertEqual(v_trial["entryTier"], "WAIT")
        self.assertIn(
            "時期前",
            compute_action_suggestion(
                v_trial["verdict"], ok_gates, "NEAR_ZONE", False, [], [], False,
                schedule_early=True, next_step_notify_date="2027-01-20",
            ),
        )

        # FULL (IN_ZONE ADD) + 28 days early -> downgraded to TRIAL (ADD)
        v_full = {"verdict": "ADD", "entryTier": "FULL", "priceZone": "IN_ZONE", "gateBlocked": False}
        apply_schedule_early_downgrade(v_full, steps_far, base_date=dt.date(2026, 12, 23), is_holding=True)
        self.assertTrue(v_full["scheduleEarly"])
        self.assertEqual(v_full["verdict"], "ADD")
        self.assertEqual(v_full["entryTier"], "TRIAL")

        # Within 7 days -> NO downgrade
        steps_near = [{"step": 1, "isDone": False, "notifyDate": "2026-12-28"}]
        v_near = {"verdict": "BUY", "entryTier": "FULL", "priceZone": "IN_ZONE", "gateBlocked": False}
        apply_schedule_early_downgrade(v_near, steps_near, base_date=dt.date(2026, 12, 23), is_holding=False)
        self.assertFalse(v_near["scheduleEarly"])
        self.assertEqual(v_near["verdict"], "BUY")
        self.assertEqual(v_near["entryTier"], "FULL")

    def test_friday_review_parser_and_100pct_ratio_guard(self):
        import datetime as dt
        from scenario_parser import merge_updated_steps, parse_scenario_review_payload

        raw = """総括テキスト
```json
{
  "reviews": [
    {
      "symbol": "GOOGL",
      "needsUpdate": true,
      "changeSummary": "古い5DMA($267)を$275〜$285へ更新",
      "updatedSteps": [
        {"step": 2, "period": "2027年1月上旬", "notifyDate": "2027-01-08", "ratio": "20%", "aim": "押し目", "condition": "$275〜$285"},
        {"step": 3, "period": "2027年2月上旬", "notifyDate": "2027-02-05", "ratio": "20%", "aim": "最終枠", "condition": "Q4決算後"}
      ]
    },
    {"symbol": "SPCX", "needsUpdate": false, "changeSummary": "変更なし"}
  ]
}
```"""
        reviews = parse_scenario_review_payload(raw, base_date=dt.date(2026, 12, 25))
        self.assertEqual(len(reviews), 2)
        self.assertTrue(reviews[0]["needsUpdate"])
        self.assertFalse(reviews[1]["needsUpdate"])

        # Existing step 1 is 40% done; AI output 20%+20%=40% (short by 20%) -> rescaled to 30%+30%=60% (total 100%)
        existing = [{"step": 1, "isDone": True, "ratio": "40%", "notifyDate": "2026-11-05"}]
        merged = merge_updated_steps(existing, reviews[0]["updatedSteps"], base_date=dt.date(2026, 12, 25))
        self.assertIsNotNone(merged)
        self.assertEqual(len(merged), 3)
        self.assertTrue(merged[0]["isDone"])
        self.assertEqual(merged[0]["ratio"], "40%")
        self.assertEqual(sum(int(s["ratio"].rstrip("%")) for s in merged), 100)

        # Already 100% done -> returns None (protected)
        all_done = [
            {"step": 1, "isDone": True, "ratio": "40%"},
            {"step": 2, "isDone": True, "ratio": "60%"},
        ]
        self.assertIsNone(merge_updated_steps(all_done, reviews[0]["updatedSteps"], base_date=dt.date(2026, 12, 25)))

    def test_recent_buy_cooldown_14_days_forces_hold(self):
        import datetime as dt
        from scenario_parser import apply_schedule_early_downgrade, compute_action_suggestion

        ok_gates = {"premise": "OK", "event": "OK", "knife": "OK"}
        steps_recent = [
            {"step": 1, "isDone": True, "doneAt": "2026-12-11", "notifyDate": "2026-12-11"},
            {"step": 2, "isDone": True, "doneAt": "2026-12-22", "notifyDate": "2026-12-18"},
            {"step": 3, "isDone": False, "notifyDate": "2027-01-18"},
        ]
        # 3 days after 12/22 purchase -> forced HOLD even in IN_ZONE
        v = {"verdict": "ADD", "entryTier": "FULL", "priceZone": "IN_ZONE", "gateBlocked": False}
        apply_schedule_early_downgrade(v, steps_recent, base_date=dt.date(2026, 12, 25), is_holding=True)
        self.assertTrue(v["recentBuyCooldown"])
        self.assertEqual(v["lastBuyDate"], "2026-12-22")
        self.assertEqual(v["daysSinceLastBuy"], 3)
        self.assertEqual(v["verdict"], "HOLD")
        self.assertEqual(v["entryTier"], "WAIT")
        sugg = compute_action_suggestion(
            v["verdict"], ok_gates, "IN_ZONE", False, [], [], False,
            recent_buy_cooldown=True, last_buy_date="2026-12-22", days_since_last_buy=3,
        )
        self.assertIn("クールダウン待機", sugg)

        # 14 days after purchase -> cooldown cleared
        v2 = {"verdict": "ADD", "entryTier": "FULL", "priceZone": "IN_ZONE", "gateBlocked": False}
        apply_schedule_early_downgrade(v2, steps_recent, base_date=dt.date(2027, 1, 5), is_holding=True)
        self.assertFalse(v2["recentBuyCooldown"])


if __name__ == "__main__":
    unittest.main()
