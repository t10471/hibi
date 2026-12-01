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
}
