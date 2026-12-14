package com.gami13.gamimediaharvester.locales

import androidx.core.os.LocaleListCompat
import java.util.Locale

fun LocaleCode.toListCompat(): LocaleListCompat = LocaleListCompat.forLanguageTags(code)

fun LocaleCode.formatName(): String {
    val locale = Locale.forLanguageTag(code)
    val parts = code.split("-")
    val base = locale.getDisplayLanguage(locale).replaceFirstChar { it.titlecase(locale) }
    return if (parts.size > 1 && !parts[0].equals(parts[1], ignoreCase = true)) {
        "$base (${parts[1]})"
    } else {
        base
    }
}

fun LocaleCode.Companion.fromTag(tag: String): LocaleCode? =
    LocaleCode.entries.firstOrNull { it.code.equals(tag, ignoreCase = true) }
