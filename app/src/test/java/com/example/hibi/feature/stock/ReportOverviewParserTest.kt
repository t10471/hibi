package com.example.hibi.feature.stock

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportOverviewParserTest {
    @Test
    fun parsesWeeklyMetricsSectorsStanceAndReviews() {
        val sample = """
            ### 1-1. 最新マーケット概況
            | 指標・資産 | 最新水準（日時） | 直近動向・トレンド | マクロ含意 |
            |---|---|---|---|
            | S&P 500 | 7,297.49 | 前日比+1.60% / 週間+5.6% | 反発 |
            | 日経平均株価 | 59,461.23円 | +1.28% | 6万円窺う |

            ### 1-2. 景気局面判定とセクター評価
            * **マクロ局面判定（高金利・インフレ粘着下での選別拡大期）**:
              * **米国**: 強い需要と高い金利が続く。
              * **日本**: 日銀12月利上げ観測。

            | セクター | 中長期評価 | 追い風要因 | リスク |
            |---|---|---|---|
            | **電力網・重工インフラ** | **最有力（オーバーウェイト）** | 受注残拡大 | 納期 |
            | **公益・不動産** | **回避（アンダーウェイト）** | 金利高 | 信用不安 |

            ## 2. 過去提案・判定履歴の振り返り
            | 銘柄 | 過去の判定・狙い目 | 推移 | 検証結果・学び |
            |---|---|---|---|
            | **MU**（11/24提案） | $610〜$660 | 反発 | **◎ 的中**: 高値追い回避 |
        """.trimIndent()

        val parsed = parseReportOverview(sample)
        assertEquals("マクロ局面判定（高金利・インフレ粘着下での選別拡大期）", parsed.stance)
        assertEquals(2, parsed.metrics.size)
        assertEquals("S&P 500", parsed.metrics[0].label)
        assertEquals(2, parsed.sectors.size)
        assertEquals(SectorTone.STRONG, parsed.sectors[0].tone)
        assertEquals(SectorTone.CAUTION, parsed.sectors[1].tone)
        assertTrue(parsed.highlights.any { it.startsWith("米国:") })
        assertEquals(1, parsed.reviews.size)
        assertEquals("MU", parsed.reviews[0].symbol)
        assertEquals("◎ 的中", parsed.reviews[0].outcome)
    }
}
