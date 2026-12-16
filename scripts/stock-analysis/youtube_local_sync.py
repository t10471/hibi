#!/usr/bin/env python3
"""Local Mac summarizer for YouTube channels (stock & workout) -> Firestore + FCM alerts.

Runs on Mac mini (e.g. via launchd) using:
1. Official YouTube Atom RSS (free, zero auth)
2. yt-dlp local caption extraction (free, residential IP)
3. Google Gemini CLI (@google/gemini-cli) authenticated with Google AI Pro OAuth (no API key billing)
4. Firestore `stock_channel_briefs/{videoId}` and `workout_channel_briefs/{videoId}`
5. FCM push notification (via `fcm_tokens`) when new workout videos are summarized

Security note:
Logs only non-sensitive status/video IDs/titles; credentials remain outside git
(e.g. ~/.config/hibi/firebase-service-account.json).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
FUNCTIONS_STOCK_DIR = REPO_ROOT / "functions-stock"
if str(FUNCTIONS_STOCK_DIR) not in sys.path:
    sys.path.insert(0, str(FUNCTIONS_STOCK_DIR))

from youtube_channel import (  # noqa: E402
    COLLECTION_CHANNEL_BRIEFS,
    COLLECTION_WORKOUT_BRIEFS,
    DEFAULT_YOUTUBE_CHANNELS,
    WORKOUT_YOUTUBE_CHANNELS,
    fetch_channel_rss,
    parse_iso_datetime,
)

DEFAULT_SERVICE_ACCOUNT_PATH = Path.home() / ".config" / "hibi" / "firebase-service-account.json"
DEFAULT_YOUTUBE_CLI_MODEL = "gemini-4-neon"
DEFAULT_MAX_TRANSCRIPT_CHARS = 24000
DEFAULT_MAX_AGE_HOURS = 48

_VTT_TIME_RE = re.compile(r"^\d{2}:\d{2}:\d{2}\.\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}\.\d{3}")
_VTT_SHORT_TIME_RE = re.compile(r"^\d{2}:\d{2}\.\d{3}\s+-->\s+\d{2}:\d{2}\.\d{3}")
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_NOISE_TAG_RE = re.compile(r"\[(?:音楽|拍手|笑|Music|Applause)\]", re.IGNORECASE)


def clean_vtt_transcript(vtt_text: str, max_chars: int = DEFAULT_MAX_TRANSCRIPT_CHARS) -> str:
    """Strip WebVTT timestamps/tags and deduplicate rolling YouTube auto-caption lines."""
    if not (vtt_text or "").strip():
        return ""

    deduped: list[str] = []
    for raw_line in vtt_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith(("WEBVTT", "Kind:", "Language:", "NOTE", "STYLE")):
            continue
        if _VTT_TIME_RE.match(line) or _VTT_SHORT_TIME_RE.match(line):
            continue
        if line.isdigit():
            continue

        cleaned = _HTML_TAG_RE.sub("", line)
        cleaned = _NOISE_TAG_RE.sub("", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        if not cleaned:
            continue

        if deduped:
            prev = deduped[-1]
            if cleaned == prev or prev.endswith(cleaned):
                continue
            if cleaned.startswith(prev):
                deduped[-1] = cleaned
                continue
        deduped.append(cleaned)

    joined = "\n".join(deduped).strip()
    if len(joined) <= max_chars:
        return joined

    head_budget = int(max_chars * 0.65)
    tail_budget = max_chars - head_budget - 20
    return f"{joined[:head_budget].rstrip()}\n...(中略)...\n{joined[-tail_budget:].lstrip()}"


def resolve_binary(candidates: list[str | Path]) -> str | None:
    """Find the first executable binary among explicit paths and PATH."""
    for item in candidates:
        s = str(item)
        if os.path.isabs(s) and os.access(s, os.X_OK):
            return s
        found = shutil.which(s)
        if found:
            return found
    return None


def fetch_transcript_with_ytdlp(
    video_url: str,
    video_id: str,
    ytdlp_bin: str | None = None,
    node_bin: str | None = None,
    timeout_sec: int = 90,
) -> str:
    """Download Japanese (or English fallback) VTT captions via yt-dlp without downloading video."""
    ytdlp = ytdlp_bin or resolve_binary(
        [
            SCRIPT_DIR / ".venv" / "bin" / "yt-dlp",
            "yt-dlp",
        ]
    )
    if not ytdlp:
        print("[WARN] yt-dlp not found; skipping caption extraction.")
        return ""

    node = node_bin or resolve_binary(
        [
            Path.home() / ".local" / "share" / "mise" / "installs" / "node" / "24" / "bin" / "node",
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "node",
        ]
    )

    with tempfile.TemporaryDirectory(prefix="hibi_yt_sub_") as tmpdir:
        cmd = [
            ytdlp,
            "--no-warnings",
            "--skip-download",
            "--write-auto-subs",
            "--write-subs",
            "--sub-langs",
            "ja,en",
            "--sub-format",
            "vtt",
            "-o",
            str(Path(tmpdir) / "%(id)s.%(ext)s"),
        ]
        if node:
            cmd.extend(["--js-runtimes", f"node:{node}"])
        cmd.append(video_url)

        try:
            res = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
            )
        except subprocess.TimeoutExpired:
            print(f"[WARN] yt-dlp timed out for {video_id}")
            return ""

        ja_files = sorted(Path(tmpdir).glob(f"{video_id}*.ja*.vtt"))
        vtt_files = ja_files or sorted(Path(tmpdir).glob(f"{video_id}*.vtt"))
        if not vtt_files:
            if res.returncode != 0:
                print(f"[WARN] yt-dlp exited {res.returncode} with no captions for {video_id}")
            return ""

        raw_vtt = vtt_files[0].read_text(encoding="utf-8", errors="ignore")
        return clean_vtt_transcript(raw_vtt)


def build_summary_prompt(entry: dict[str, Any], transcript: str) -> str:
    """Build the stock market insight extraction prompt for Gemini CLI."""
    chapters = entry.get("chapters") or []
    chapters_block = "\n".join(f"- {c}" for c in chapters) if chapters else "（目次なし）"
    transcript_block = (
        transcript
        if transcript
        else "（字幕を取得できませんでした。タイトル・目次・URL情報から分かる範囲のみ要約し、推測は避けてください。）"
    )

    return (
        "あなたは個人投資家向けマーケットリサーチアシスタントです。\n"
        "以下の投資解説 YouTube 動画の文字起こし・目次から、毎日の株式投資判断（日経平均・米国株・保有/監視銘柄の売買判定）の参考になる要点だけを正確に抽出してください。\n"
        "※煽り表現や挨拶は除き、客観的な材料・指標・懸念リスク・言及された銘柄・タイムラインだけを簡潔にまとめてください。\n\n"
        f"- チャンネル: {entry.get('channelName', '')}\n"
        f"- タイトル: {entry.get('title', '')}\n"
        f"- 公開日時(UTC): {entry.get('published', '')}\n"
        f"- URL: {entry.get('url', '')}\n\n"
        f"## 概要欄の目次\n{chapters_block}\n\n"
        f"## 動画文字起こし\n{transcript_block}\n\n"
        "必ず次の JSON 形式だけを出力してください（マークダウンのコードブロックあり/なし不問、余計な前置き不要）：\n"
        "※重要: 動画内で紹介されていても『値動きが激しくておすすめしない』『仕手・材料株』『下方修正・訴訟・規制警戒』と注意喚起されている銘柄は、必ず `cautionOrAvoidStocks` に入れ、絶対に `positiveThemesOrStocks` に入れないこと。\n"
        "{\n"
        '  "marketMood": "強気 / やや強気 / 中立 / やや弱気 / 警戒 のいずれか",\n'
        '  "summary": "1) 地合い・指数/金利/為替の要点、2) 注目セクター・テーマ、3) 警戒リスク・イベント、4) 個別銘柄の材料まとめ を4〜6行の簡潔な日本語箇条書きで記述（最大600字）",\n'
        '  "positiveThemesOrStocks": ["構造的追い風・好業績として前向きに評価されたセクター・テーマ・銘柄（理由一言付き、最大6個）"],\n'
        '  "cautionOrAvoidStocks": ["値動きが激しく非推奨・材料株・下方修正・訴訟・セクター逆風など警戒すべき銘柄やセクター（理由一言付き、最大6個）"],\n'
        '  "neutralMentions": ["上記以外の単なる決算速報・ニュース・指数言及として出た銘柄（最大6個）"],\n'
        '  "keyDrivers": ["相場を動かしている主因を1〜3個（短文）"],\n'
        '  "risks": ["指摘されたリスク・注意点を1〜3個（短文）"]\n'
        "}"
    )


def build_workout_summary_prompt(entry: dict[str, Any], transcript: str) -> str:
    """Build the evidence-based workout/nutrition insight extraction prompt for Gemini CLI."""
    chapters = entry.get("chapters") or []
    chapters_block = "\n".join(f"- {c}" for c in chapters) if chapters else "（目次なし）"
    description_head = (entry.get("description") or "").strip()[:800]
    transcript_block = (
        transcript
        if transcript
        else f"（字幕を取得できませんでした。タイトル・概要欄から分かる範囲のみ要約し、推測は避けてください。）\n概要欄抜粋:\n{description_head}"
    )

    return (
        "あなたは筋トレ・栄養・スポーツ科学のリサーチアシスタントです。\n"
        "以下のフィットネス系 YouTube 動画の文字起こし・目次から、忙しい社会人が日々の筋トレや食事・減量・サプリ管理にそのまま活かせる要点だけを正確に抽出してください。\n"
        "※挨拶や宣伝、過度な煽りは省き、具体的な種目・セット数/回数・フォームのコツ・栄養摂取量・科学的根拠や注意点を分かりやすい日本語でまとめてください。\n\n"
        f"- チャンネル: {entry.get('channelName', '')}\n"
        f"- タイトル: {entry.get('title', '')}\n"
        f"- 公開日時(UTC): {entry.get('published', '')}\n"
        f"- URL: {entry.get('url', '')}\n\n"
        f"## 概要欄の目次\n{chapters_block}\n\n"
        f"## 動画文字起こし\n{transcript_block}\n\n"
        "必ず次の JSON 形式だけを出力してください（マークダウンのコードブロックあり/なし不問、余計な前置き不要）：\n"
        "{\n"
        '  "category": "筋トレ / 栄養・サプリ / 減量・有酸素 / 研究解説 / フォーム・ケガ予防 / その他 のいずれか",\n'
        '  "summary": "動画全体の結論と実践ポイントを3〜5行の簡潔な日本語箇条書きで記述（最大600字）",\n'
        '  "keyTakeaways": ["明日からそのまま試せる具体アクション（種目・量・頻度など）を1〜4個"],\n'
        '  "targetMusclesOrTopics": ["関連する部位（胸/肩/背中/脚など）やテーマ・成分名（EAA/体脂肪など）を最大6個"],\n'
        '  "cautions": ["注意点や誤解しやすい落とし穴があれば1〜2個（短文）"]\n'
        "}"
    )


def _unwrap_gemini_json_candidate(raw: str) -> tuple[str, dict[str, Any] | None]:
    text = (raw or "").strip()
    if not text:
        return ("", None)

    try:
        envelope = json.loads(text)
        if isinstance(envelope, dict) and isinstance(envelope.get("response"), str):
            text = envelope["response"].strip()
    except json.JSONDecodeError:
        pass

    candidate = text
    fence = re.search(r"```(?:json)?\s*\n(.*?)\n```", text, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        candidate = fence.group(1).strip()
    else:
        start = candidate.find("{")
        end = candidate.rfind("}")
        if start != -1 and end > start:
            candidate = candidate[start : end + 1]

    try:
        parsed = json.loads(candidate)
        if isinstance(parsed, dict):
            return (text, parsed)
    except json.JSONDecodeError:
        pass
    return (text, None)


def parse_summary_output(raw: str) -> dict[str, Any]:
    """Parse Gemini CLI JSON/text output into normalized stock brief fields."""
    text, parsed = _unwrap_gemini_json_candidate(raw)
    if parsed and str(parsed.get("summary") or "").strip():
        positives = [
            str(x).strip() for x in (parsed.get("positiveThemesOrStocks") or []) if str(x).strip()
        ][:8]
        cautions = [
            str(x).strip() for x in (parsed.get("cautionOrAvoidStocks") or []) if str(x).strip()
        ][:8]
        neutrals = [
            str(x).strip() for x in (parsed.get("neutralMentions") or []) if str(x).strip()
        ][:8]
        raw_mentioned = [
            str(x).strip() for x in (parsed.get("mentionedSymbols") or []) if str(x).strip()
        ]
        mentioned = raw_mentioned[:12] if raw_mentioned else (positives + cautions + neutrals)[:12]
        return {
            "marketMood": str(parsed.get("marketMood") or "").strip(),
            "summary": str(parsed.get("summary") or "").strip(),
            "positiveThemesOrStocks": positives,
            "cautionOrAvoidStocks": cautions,
            "neutralMentions": neutrals,
            "mentionedSymbols": mentioned,
            "keyDrivers": [
                str(x).strip() for x in (parsed.get("keyDrivers") or []) if str(x).strip()
            ][:5],
            "risks": [str(x).strip() for x in (parsed.get("risks") or []) if str(x).strip()][:5],
        }
    return {
        "marketMood": "",
        "summary": text[:780].strip(),
        "positiveThemesOrStocks": [],
        "cautionOrAvoidStocks": [],
        "neutralMentions": [],
        "mentionedSymbols": [],
        "keyDrivers": [],
        "risks": [],
    }


def parse_workout_summary_output(raw: str) -> dict[str, Any]:
    """Parse Gemini CLI JSON/text output into normalized workout brief fields."""
    text, parsed = _unwrap_gemini_json_candidate(raw)
    if parsed and str(parsed.get("summary") or "").strip():
        return {
            "category": str(parsed.get("category") or "筋トレ").strip(),
            "summary": str(parsed.get("summary") or "").strip(),
            "keyTakeaways": [
                str(x).strip() for x in (parsed.get("keyTakeaways") or []) if str(x).strip()
            ][:5],
            "targetMusclesOrTopics": [
                str(x).strip() for x in (parsed.get("targetMusclesOrTopics") or []) if str(x).strip()
            ][:8],
            "cautions": [str(x).strip() for x in (parsed.get("cautions") or []) if str(x).strip()][:4],
        }
    return {
        "category": "その他",
        "summary": text[:780].strip(),
        "keyTakeaways": [],
        "targetMusclesOrTopics": [],
        "cautions": [],
    }


def summarize_with_gemini_cli(
    prompt: str,
    gemini_bin: str | None = None,
    node_bin: str | None = None,
    model: str | None = None,
    timeout_sec: int = 180,
) -> str:
    """Run headless Gemini CLI passing the full prompt over stdin."""
    gemini = gemini_bin or resolve_binary(
        [
            Path.home() / ".local" / "share" / "mise" / "installs" / "node" / "24" / "bin" / "gemini",
            "/opt/homebrew/bin/gemini",
            "/usr/local/bin/gemini",
            "gemini",
        ]
    )
    if not gemini:
        raise RuntimeError("gemini CLI not found. Install with: npm install -g @google/gemini-cli")

    node = node_bin or resolve_binary(
        [
            Path.home() / ".local" / "share" / "mise" / "installs" / "node" / "24" / "bin" / "node",
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "node",
        ]
    )
    env = os.environ.copy()
    if node:
        node_dir = str(Path(node).parent)
        env["PATH"] = f"{node_dir}:{env.get('PATH', '')}"

    cmd = [
        gemini,
        "-p",
        "上記の内容に基づき、指示されたJSON形式のみを出力してください。",
        "-o",
        "json",
        "--approval-mode",
        "plan",
        "--skip-trust",
    ]
    if model and model.strip():
        cmd.extend(["-m", model.strip()])

    with tempfile.TemporaryDirectory(prefix="hibi_gemini_cwd_") as empty_cwd:
        res = subprocess.run(
            cmd,
            input=prompt,
            cwd=empty_cwd,
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )

    if res.returncode != 0:
        err_hint = (res.stderr or res.stdout or "").strip()[:300]
        raise RuntimeError(f"gemini CLI exited {res.returncode}: {err_hint}")
    return res.stdout


def init_firestore_local():
    """Initialize Firestore using local service account JSON or Application Default Credentials."""
    import firebase_admin
    from firebase_admin import credentials, firestore

    if firebase_admin._apps:
        return firestore.client()

    sa_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if sa_json:
        cred = credentials.Certificate(json.loads(sa_json))
        firebase_admin.initialize_app(cred)
        return firestore.client()

    sa_path_candidates = [
        os.environ.get("FIREBASE_SERVICE_ACCOUNT_PATH", "").strip(),
        os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "").strip(),
        str(DEFAULT_SERVICE_ACCOUNT_PATH),
    ]
    for p in sa_path_candidates:
        if p and Path(p).expanduser().is_file():
            cred = credentials.Certificate(str(Path(p).expanduser()))
            firebase_admin.initialize_app(cred)
            return firestore.client()

    try:
        firebase_admin.initialize_app()
        return firestore.client()
    except Exception as exc:
        raise RuntimeError(
            "Firestore credentials not found. Place Firebase Service Account JSON at "
            f"{DEFAULT_SERVICE_ACCOUNT_PATH} or set FIREBASE_SERVICE_ACCOUNT_PATH. ({exc})"
        ) from exc


def send_workout_video_push(db: Any, new_briefs: list[dict[str, Any]]) -> None:
    """Send an FCM push notification when 1 or more new workout videos are summarized."""
    if not new_briefs:
        return
    try:
        from firebase_admin import messaging

        tokens = [d.id for d in db.collection("fcm_tokens").stream()]
        if not tokens:
            print("[INFO] No FCM tokens registered; skipping workout push alert.")
            return

        first = new_briefs[0]
        ch = str(first.get("channelName") or "筋トレYouTube").strip()
        title = str(first.get("title") or "").strip()
        summary = re.sub(r"\s+", " ", str(first.get("summary") or "")).strip()
        if len(new_briefs) == 1:
            notif_title = f"💪 筋トレ動画更新: {ch}"
            notif_body = f"「{title}」\n{summary[:110]}" if summary else f"「{title}」を要約しました。"
        else:
            notif_title = f"💪 筋トレYouTube 新着要約 ({len(new_briefs)}本)"
            lines = [f"・[{b.get('channelName')}] {str(b.get('title') or '')[:32]}" for b in new_briefs[:3]]
            notif_body = "\n".join(lines)

        msg = messaging.MulticastMessage(
            tokens=tokens,
            notification=messaging.Notification(
                title=notif_title,
                body=notif_body,
            ),
            android=messaging.AndroidConfig(
                priority="high",
                notification=messaging.AndroidNotification(channel_id="workout_videos"),
            ),
            data={"nav_tab": "workout", "nav_subtab": "videos"},
        )
        res = messaging.send_each_for_multicast(msg)
        print(f"[INFO] Sent workout YouTube push alert (success={res.success_count}, failure={res.failure_count}).")
    except Exception as exc:
        print(f"[WARN] Failed sending workout push alert: {exc}")


def notify_macos_summary(new_briefs: list[dict[str, Any]]) -> None:
    """Best-effort macOS Notification Center alert for local desktop visibility."""
    if sys.platform != "darwin" or not new_briefs:
        return
    first = new_briefs[0]
    subtitle = str(first.get("channelName") or "Hibi YouTube").replace('"', "'")
    msg = (
        str(first.get("title") or "").replace('"', "'")
        if len(new_briefs) == 1
        else f"{len(new_briefs)}本の新着動画を要約してアプリへ反映しました"
    )
    script = f'display notification "{msg[:120]}" with title "Hibi YouTube要約" subtitle "{subtitle[:60]}"'
    try:
        subprocess.run(["osascript", "-e", script], capture_output=True, timeout=5)
    except Exception:
        pass


def _sync_channel_group(
    *,
    channels: list[dict[str, str]],
    collection_name: str,
    domain: str,
    db: Any,
    now_utc: dt.datetime,
    cutoff: dt.datetime,
    limit: int,
    force: bool,
    dry_run: bool,
    skip_llm: bool,
    model: str | None,
) -> list[dict[str, Any]]:
    saved_items: list[dict[str, Any]] = []
    prompt_fn = build_workout_summary_prompt if domain == "workout" else build_summary_prompt
    parse_fn = parse_workout_summary_output if domain == "workout" else parse_summary_output

    for ch in channels:
        entries = fetch_channel_rss(channel_id=ch["id"], channel_name=ch["name"])
        if not entries:
            print(f"[WARN] No RSS entries found for {ch['handle']}")
            continue

        recent_entries = []
        for e in entries:
            pub_dt = parse_iso_datetime(e.get("published") or "")
            if pub_dt is not None and pub_dt < cutoff:
                continue
            recent_entries.append(e)
        recent_entries = recent_entries[:limit]

        if not recent_entries:
            print(f"[INFO] No new videos within cutoff for {ch['handle']}.")
            continue

        for entry in recent_entries:
            vid = entry["videoId"]
            existing_data: dict[str, Any] = {}
            is_retry_for_transcript = False
            if db is not None and not force:
                existing = db.collection(collection_name).document(vid).get()
                if existing.exists:
                    existing_data = existing.to_dict() or {}
                    has_summary = bool(existing_data.get("summary"))
                    has_transcript = (
                        int(existing_data.get("transcriptChars") or 0) > 0
                        or str(existing_data.get("sourceKind") or "") == "local_transcript_gemini_cli"
                    )
                    if has_summary and has_transcript:
                        print(f"[SKIP] Already summarized with transcript ({domain}): {vid} ({entry['title'][:36]})")
                        continue
                    if has_summary and not has_transcript:
                        is_retry_for_transcript = True

            print(
                f"[INFO] {'Retrying captions' if is_retry_for_transcript else 'Processing'} ({domain}) {vid}: {entry['title']}"
            )
            transcript = fetch_transcript_with_ytdlp(entry["url"], vid)
            if is_retry_for_transcript and not transcript:
                print(f"[SKIP] Still no captions available ({domain}): {vid}")
                continue
            source_kind = "local_transcript_gemini_cli" if transcript else "local_metadata_gemini_cli"
            print(f"[INFO] Transcript chars={len(transcript)}, chapters={len(entry.get('chapters') or [])}")

            if skip_llm:
                parsed = (
                    {
                        "category": "筋トレ",
                        "summary": f"(skip-llm dry run) transcript={len(transcript)} chars",
                        "keyTakeaways": [],
                        "targetMusclesOrTopics": [],
                        "cautions": [],
                    }
                    if domain == "workout"
                    else {
                        "marketMood": "",
                        "summary": f"(skip-llm dry run) transcript={len(transcript)} chars",
                        "mentionedSymbols": [],
                        "keyDrivers": [],
                        "risks": [],
                    }
                )
            else:
                prompt = prompt_fn(entry, transcript)
                raw_out = summarize_with_gemini_cli(prompt, model=model)
                parsed = parse_fn(raw_out)

            utc_now = now_utc.isoformat()
            doc_payload = {
                "videoId": vid,
                "domain": domain,
                "channelId": entry["channelId"],
                "channelName": entry["channelName"],
                "channelHandle": ch["handle"],
                "title": entry["title"],
                "url": entry["url"],
                "published": entry["published"],
                "chapters": entry.get("chapters") or [],
                "transcriptChars": len(transcript),
                "sourceKind": source_kind,
                "updatedAt": utc_now,
                **parsed,
            }

            if dry_run:
                print(f"--- DRY RUN SUMMARY ({domain}) ---")
                print(json.dumps(doc_payload, ensure_ascii=False, indent=2))
                saved_items.append(doc_payload)
                continue

            db.collection(collection_name).document(vid).set(doc_payload, merge=True)
            print(f"[OK] Saved {collection_name}/{vid}")
            saved_items.append(doc_payload)

    return saved_items


def sync_channels(
    *,
    domain: str = "all",
    max_age_hours: int = DEFAULT_MAX_AGE_HOURS,
    limit: int = 2,
    force: bool = False,
    dry_run: bool = False,
    skip_llm: bool = False,
    no_push: bool = False,
    model: str | None = None,
) -> int:
    """Fetch recent stock and/or workout channel videos, summarize via Gemini CLI, store in Firestore."""
    now_utc = dt.datetime.now(dt.timezone.utc)
    cutoff = now_utc - dt.timedelta(hours=max_age_hours)
    db = None if dry_run else init_firestore_local()

    total_processed = 0
    if domain in ("stock", "all"):
        stock_saved = _sync_channel_group(
            channels=DEFAULT_YOUTUBE_CHANNELS,
            collection_name=COLLECTION_CHANNEL_BRIEFS,
            domain="stock",
            db=db,
            now_utc=now_utc,
            cutoff=cutoff,
            limit=limit,
            force=force,
            dry_run=dry_run,
            skip_llm=skip_llm,
            model=model,
        )
        total_processed += len(stock_saved)

    if domain in ("workout", "all"):
        workout_saved = _sync_channel_group(
            channels=WORKOUT_YOUTUBE_CHANNELS,
            collection_name=COLLECTION_WORKOUT_BRIEFS,
            domain="workout",
            db=db,
            now_utc=now_utc,
            cutoff=cutoff,
            limit=limit,
            force=force,
            dry_run=dry_run,
            skip_llm=skip_llm,
            model=model,
        )
        total_processed += len(workout_saved)
        if workout_saved and not dry_run and not skip_llm:
            if not no_push:
                send_workout_video_push(db, workout_saved)
            notify_macos_summary(workout_saved)

    print(f"[DONE] YouTube local sync finished (domain={domain}, processed={total_processed}).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Local Mac YouTube channel summarizer for Hibi")
    parser.add_argument("--domain", choices=["all", "stock", "workout"], default="all")
    parser.add_argument("--max-age-hours", type=int, default=DEFAULT_MAX_AGE_HOURS)
    parser.add_argument("--limit", type=int, default=2, help="Max recent videos per channel per run")
    parser.add_argument("--force", action="store_true", help="Re-summarize even if already in Firestore")
    parser.add_argument("--dry-run", action="store_true", help="Do not read/write Firestore or send push")
    parser.add_argument("--skip-llm", action="store_true", help="Skip Gemini CLI call (caption extraction test)")
    parser.add_argument("--no-push", action="store_true", help="Do not send FCM notification on new videos")
    parser.add_argument(
        "--model",
        default=os.environ.get("GEMINI_CLI_MODEL", DEFAULT_YOUTUBE_CLI_MODEL),
        help="Gemini CLI model override (default: gemini-4-neon)",
    )
    args = parser.parse_args()

    return sync_channels(
        domain=args.domain,
        max_age_hours=args.max_age_hours,
        limit=args.limit,
        force=args.force,
        dry_run=args.dry_run,
        skip_llm=args.skip_llm,
        no_push=args.no_push,
        model=args.model or None,
    )


if __name__ == "__main__":
    raise SystemExit(main())
