package com.example.hibi.data

import org.junit.Assert.assertEquals
import org.junit.Test

class StockModelsTest {
    @Test
    fun effectiveStatusPromotesWatchWithDoneStepToHolding() {
        val doneStep = BuyStep(
            step = 1,
            period = "2026-11",
            notifyDate = "2026-11-25",
            ratio = "30%",
            aim = "初回",
            condition = "底固め",
            isDone = true,
        )
        val watchWithDone = StockScenario(
            id = "1",
            symbol = "GOOGL",
            name = "Alphabet",
            status = "WATCH",
            targetHorizon = "$280",
            summary = "test",
            steps = listOf(doneStep),
        )
        assertEquals("HOLDING", watchWithDone.effectiveStatus)

        val archivedWithDone = watchWithDone.copy(status = "ARCHIVED")
        assertEquals("ARCHIVED", archivedWithDone.effectiveStatus)

        val unpurchasedWatch = watchWithDone.copy(steps = listOf(doneStep.copy(isDone = false)))
        assertEquals("WATCH", unpurchasedWatch.effectiveStatus)
    }

    @Test
    fun scoreBreakdownComputesSum() {
        val sb = ScoreBreakdown(price = 24, timing = 11, technical = 13, event = 8, fundamental = 16)
        assertEquals(72, sb.computedTotal)
    }

    @Test
    fun extractsCurrentPriceFromExplicitOrOneLiner() {
        assertEquals("$295.16 (+7.35%)", extractCurrentPrice("$295.16 (+7.35%)", "総合57点｜現在$290"))
        assertEquals("$61.58(+1.1%)", extractCurrentPrice(null, "総合73点｜現在$61.58(+1.1%)と底打ち"))
        assertEquals("2,873円(+1.7%)", extractCurrentPrice("", "総合66点｜現在2,873円(+1.7%)と3連騰"))
        assertEquals("", extractCurrentPrice(null, "押し目待ち"))
    }

    @Test
    fun detectsGateReasonsFromBreakdown() {
        val blocked = ScoreBreakdown(price = 28, timing = 13, technical = 8, event = 4, fundamental = 16)
        val reasons = detectGateReasons(blocked)
        assertEquals(2, reasons.size)
        val clean = ScoreBreakdown(price = 24, timing = 12, technical = 14, event = 9, fundamental = 16)
        assertEquals(0, detectGateReasons(clean).size)
    }
}
