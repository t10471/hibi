package com.example.hibi.feature.workout

import org.junit.Assert.assertEquals
import org.junit.Test

class WorkoutVideoBriefsFormatterTest {
    @Test
    fun formatsIsoTimestampInJst() {
        assertEquals("2026/11/29 20:00 JST", formatJstTimestamp("2026-11-29T11:00:38+00:00"))
        assertEquals("", formatJstTimestamp("  "))
        assertEquals("not-a-date", formatJstTimestamp("not-a-date"))
    }
}
