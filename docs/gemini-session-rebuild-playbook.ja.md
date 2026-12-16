# Gemini Web 株セッション再作成プレイブック（スキル更新時の標準手順）

投資判断スキル（`stock-risk-gatekeeper`）を更新した際、古いルールの会話履歴を引きずらないように **Gemini Web（`gemini.google.com`）の既存株セッションを最新スキルで作り直し、Firestore (`stock_scenarios`) の共有URLを同期する** ための標準手順です。

---

## Git 管理の正本ファイル

Gemini Web は **Gem → スキル（`https://gemini.google.com/customize/skills`）** へ移行しており、以下の `.agents/skills/` 配下の 5 つがそのまま Git 管理の正本になります：

1. [.agents/skills/stock-risk-gatekeeper/SKILL.md](../.agents/skills/stock-risk-gatekeeper/SKILL.md)（買い時・ゲート＋100点＋Fear連れ安バイパス判定）
2. [.agents/skills/stock-market-analyzer/SKILL.md](../.agents/skills/stock-market-analyzer/SKILL.md)
3. [.agents/skills/sector-analyzer/SKILL.md](../.agents/skills/sector-analyzer/SKILL.md)
4. [.agents/skills/midterm-stock-planner/SKILL.md](../.agents/skills/midterm-stock-planner/SKILL.md)
5. [.agents/skills/stock-screener/SKILL.md](../.agents/skills/stock-screener/SKILL.md)

※スキル正本は **4セクション構成**（`# スキル名`＋概要 / `## When to Use` / `## Workflow` / `## Gotchas`）で統一し、`.agents/skills/<skill-name>/SKILL.md` を唯一の Git 正本とします（フロントマターの `name` / `description` が Gemini Web の「名前」「説明」、本文が「カスタム指示」に対応します）。

---

## スキル更新〜セッション作り直しの手順

### Step 1. 正本を更新して Git コミット
1. `.agents/skills/<skill-name>/SKILL.md` を 4セクション構成で更新する。
2. 必要なら `functions-stock/` や Web / Android のコードも更新し、`firebase deploy --only hosting,functions:stock` を実行する。
3. 機密情報チェックのうえ `git commit && git push` する。

### Step 2. Gemini Web の「スキル」を最新版に更新する
1. `https://gemini.google.com/customize/skills` を開く。
2. 対象スキル（`stock-risk-gatekeeper` 等）の編集画面を開き、Git 正本 `.agents/skills/<skill-name>/SKILL.md` の内容（フロントマターを除いた本文を「カスタム指示」欄、`description` を「説明」欄）に貼り付けて保存する。

### Step 3. 対象銘柄の最新シナリオ情報を Firestore から取得する
`hibi` の `stock_scenarios`（`ARCHIVED` 以外）から、各銘柄の以下を引き継ぎ用コンテキストとしてまとめる：
- 銘柄名・ティッカー・市場（例：`Alphabet Inc. (GOOGL:NASDAQ)`）
- 保有状況（`WATCH` / `HOLDING`、保有数・平均取得単価・メモ）
- 目標・投資期間（`targetHorizon`）、投資前提サマリー（`summary`）
- 現在の分割購入ステップ（`steps`：購入済 `isDone: true` と未購入の区別）

### Step 4. 最新スキルで新規セッションを作成し、URL を `hibi` に反映
1. `https://gemini.google.com/app` で新規チャットを作成する際、**必ず以下2点を設定する**（これを省くとスキルや最新株価検索が正しく動かない）：
   - **モード選択**: **`4 Neon`（詳細な分析）** を選択（`4 Hydrogen` や `自動モード` は避ける）
   - **スキル呼び出し**: プレーンテキストで名前を書くのではなく、入力欄で **`@` を入力して `@stock-risk-gatekeeper` をメンションチップとして選択**（または `https://gemini.google.com/customize/skills` の「今すぐ利用」から開始）
2. 上記の `@stock-risk-gatekeeper` チップに続けて、以下の引き継ぎプロンプトを送信して初回判定を実行させる：

```markdown
stock-risk-gatekeeper を使って、以下の投資シナリオを引き継ぎ、最新ルール（事前ゲート＋5軸100点＋Extreme Fear連れ安バイパス）で現在の買い時・買い増し判定を行ってください。

- 銘柄: <銘柄名> (<SYMBOL>:<MARKET>)
- 状況: <保有中 / 注目・様子見>（保有数: <数量>, 平均取得: <単価>）
- 目標・投資期間: <targetHorizon>
- 投資前提: <summary>
- 分割購入スケジュール:
  - 第1回 (<ratio>) [<購入済/未購入>] 通知:<notifyDate> / 時期:<period> / 条件:<condition>
  - ...
```

2. 作成されたチャットの URL（`https://gemini.google.com/app/<chat_id>`）を取得し、Firestore `stock_scenarios/<docId>.geminiShareUrl` へ上書き保存する。

### Step 5. 古い株セッションを削除（整理）
1. 新しいセッションの応答と Firestore の `geminiShareUrl` 更新が完了したことを確認する。
2. 左サイドバーから旧ルール時代の株セッションを削除し、最新セッションだけが残る状態にする。

---

## Antigravity へ依頼するときの定型プロンプト

次回以降、この手順を Antigravity に実行させたいときは以下をそのまま送ればOKです：

> `docs/gemini-session-rebuild-playbook.ja.md` の手順に従って、`.agents/skills/stock-risk-gatekeeper/SKILL.md` の最新スキルで Gemini Web の既存株セッションを作り直して、Firestore の `geminiShareUrl` も更新して。
