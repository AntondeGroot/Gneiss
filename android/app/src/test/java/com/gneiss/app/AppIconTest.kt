package com.gneiss.app

import java.time.Instant
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Test

class AppIconTest {

    /** Half past midnight in Amsterdam, which is before any clock change that night. */
    private fun halfPastMidnight(year: Int, month: Int, day: Int): Calendar =
        Calendar.getInstance(TimeZone.getTimeZone("Europe/Amsterdam")).apply {
            clear()
            set(year, month, day, 0, 30)
        }

    @Test
    fun `cracks at local midnight on the days the clocks change`() {
        val springForward = nextMidnight(halfPastMidnight(2026, Calendar.MARCH, 29))
        val fallBack = nextMidnight(halfPastMidnight(2026, Calendar.OCTOBER, 25))

        // Midnight is 22:00 UTC in summer time and 23:00 UTC in winter time.
        assertEquals(Instant.parse("2026-03-29T22:00:00Z"), Instant.ofEpochMilli(springForward))
        assertEquals(Instant.parse("2026-10-25T23:00:00Z"), Instant.ofEpochMilli(fallBack))
    }

    @Test
    fun `writes the day as the app does, whatever language the phone is in`() {
        val phoneLanguage = Locale.getDefault()
        try {
            // Egyptian Arabic formats numbers with its own digits, unless told not to.
            Locale.setDefault(Locale.forLanguageTag("ar-EG"))

            assertEquals("2026-01-05", localDay(halfPastMidnight(2026, Calendar.JANUARY, 5)))
        } finally {
            Locale.setDefault(phoneLanguage)
        }
    }
}
