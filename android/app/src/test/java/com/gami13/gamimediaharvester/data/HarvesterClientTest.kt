package com.gami13.gamimediaharvester.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HarvesterClientTest {
    @Test
    fun extractsFirstUrlFromSharedText() {
        assertEquals(
            "https://x.com/user/status/12345",
            HarvesterClient.extractFirstUrl("Check this out! https://x.com/user/status/12345."),
        )
        assertEquals(
            "https://www.reddit.com/r/videos/comments/abc/title/",
            HarvesterClient.extractFirstUrl("https://www.reddit.com/r/videos/comments/abc/title/"),
        )
        assertNull(HarvesterClient.extractFirstUrl("no link here"))
    }

    @Test
    fun formatsByteSizes() {
        assertEquals("", HarvesterClient.formatSize(0))
        assertEquals("512 KB", HarvesterClient.formatSize(512 * 1024))
        assertEquals("2.5 MB", HarvesterClient.formatSize((2.5 * 1024 * 1024).toLong()))
    }
}
